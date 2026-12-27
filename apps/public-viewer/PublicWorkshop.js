import RoomWorkshop from '../../packages/tools/collaboration/src/RoomWorkshop.js';
import WorkshopBrowserSurface from '../../packages/tools/collaboration/src/WorkshopBrowserSurface.js';

// Both public scenes use the same panel renderers, controls and address policy.
// Keep the warehouse's existing storage key. Other scenes have their own drawings.
export function mountPublicWorkshop(browser, model, {notice, close, openRooms, onGuide, project}) {
  const ctx = browser.context;
  const host = {
    ctx, client: {user: null}, message: notice, close, beforeImmersiveMenuOpen: () => ctx.input.reset(),
    editor: {document: model, get roomId(){return model.roomId;}, get root(){return model.root;}, active: false, currentProject: project,
      hooks: {unlock: () => ctx.desktopLook.unlock(), clearKeyboard: () => ctx.input.reset()}}
  };
  const workshop = ctx.workshop = host.workshop = new RoomWorkshop(host, {
    guideLabel: 'Guía', onGuide, onRequestRoom: openRooms
  });
  const surface = host.workshopBrowserSurface = new WorkshopBrowserSurface(host);
  workshop.onOpenBrowser = (item, hit) => surface.activate(item, hit);
  workshop.onCloseBrowser = () => surface.close();
  workshop.onOpenAddress = item => surface.openAddress(item);
  function escape(event) {
    if (event.code === 'Escape' && !ctx.vrMode && workshop.mode !== 'select') workshop.setMode('select');
  }
  window.addEventListener('keydown', escape);
  browser.onDispose(() => {
    window.removeEventListener('keydown', escape);
    workshop.dispose();
    delete ctx.workshop;
  });
  return {workshop, surface};
}
