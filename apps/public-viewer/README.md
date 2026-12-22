# Public viewer

The home screen and `#escenarios` show both playable previews. The museum
opens at `#demostracion` and the warehouse at `#demostracion/vr-robot-dispatch`.
The ordered list in `projects/smarttwin/public-scenes.js` drives navigation,
packaging, publication checks and the public API. Keep personal projects out of it.

The welcome link `#escaner` opens an anonymous camera trial. It loads the
camera, local video decoder and depth worker on demand. Explicit user action
is required to activate the camera. IndexedDB stores route drafts, references,
videos and per-window geometry in this browser. Compatible windows produce a
relative PLY. A second pass reconstructs textured meshes from original photos.
The optional interpolated view is excluded from GLB exports. Scanner ZIPs
keep ordered originals for local recovery or processing in Studio. Keep the capture
tool independent of the workspace API, authentication and scene snapshots.
New room captures offer an orientation-guided sphere with a local coverage map.
The optional per-photo station and viewing angles in project ZIPs are used for
guidance and candidate search. Actual depth still requires matched images taken
from different positions. Free sweeps remain available without orientation.
See the [capture guide](../../docs/photogrammetry.md#prueba-pública-sin-cuenta).

Both scenes mount the header, navigation, drone and capture toolbar through
`PublicControls.js`. Supply the scene's destinations and progress adapter there.
The shared save history uses IndexedDB and separate scene keys. The museum
stores the room, camera, panel layout, strokes and a PNG of the painted wall.
The warehouse keeps its simulation history and its independent presentation
screen. Editing a project still requires the workspace.

The two demo monitors share a sample video. New standalone monitors start
empty. In the workspace, select the monitor, choose **Tipo de pantalla → Video**,
paste the URL in **Enlace del video** and save the project.
The viewer reads the published monitor configuration. A
blank URL keeps the welcome panel visible without requesting external media.
The player handles playback and fullscreen. Existing projects keep their URLs.

Both demos register the shared Jarvis voice module through `PublicControls.js`.
Each scene supplies its own guide, audio and voice context. Museum visitors
can ask about the workshop and the current room on static hosting. The
warehouse supplies the simulation data and equipment commands. The microphone
only starts after a user action. Remote conversations require a configured
server and a signed-in account.

The scene audio mixer chooses a background on room entry. It loads recordings
on demand and releases the previous playback on transitions. A user gesture
unlocks audio where required. The menu includes volume and mute controls.
Room defaults are in `modules/turismo/functions/museo/public-assets.cjs`.
A project's explicit audio settings take priority, including silence.

The museum reuses the native stations, portals and deferred room textures.
Each room binds its native root to the shared collision world on entry. The
visitor capsule follows real support and the teleport marker checks the landing
area. Portal changes reset the tracked head sweep. Run `node tooling/qa/web-loading.cjs`
after a build to check the hall, connected rooms, keyboard and touch controls.
A static Basis worker decodes the reviewed textures without enabling dynamic
JavaScript evaluation on the page. The warehouse loads the actual source → robot → pallet conveyor → manually driven forklift
→ stock-bay simulation. The robot batch is two pallets / eight boxes. A separate
eight-carton line connects a belt, rollers, a 90° curve and a discharge belt.
There is one robot and no standalone analytics monitor in this recipe.

The pedestrian route joins two hinged entrance/exit doors through real wall
openings. Six contextual station guides reuse `BehaviorRuntime`, restricted
to `info` and `hingeDoor` behaviors, without editor or asset-library services.
Door animation invalidates collision geometry; restart restores closed leaves.
`tests/framework/public-demo-layout.test.mjs` checks carton identity across all
four segments, saved-document validation and actual door collision passages.
`tooling/qa/public-scenario-layout.cjs <public-bundle-sha256>` exercises the
compiled scene, real RayControl door actions, message visibility and restart.

Contextual messages rasterize their existing layout at 1024–4096 pixels wide
according to projected reading size. VR/mobile caps the backing store at
2048×1280 (10 MiB per active RGBA card, at most two during a fade). Linear
filtering without mipmaps prevents r112/WebGL1 from shrinking the canvas;
anisotropy is capped at four. Static messages redraw only for content changes
or resolution upgrades. `tooling/qa/contextual-message-clarity.cjs <sha256>`
captures close, distant and oblique views and verifies stereo allocation limits.

Both entries keep authoring, personal saves and the private asset library in the authenticated workspace. `SelectedSceneDocument`
is a read-only format-1 adapter; shared equipment identities, node paths and
production runtime custody remain intact. It is deliberately not a general
project importer. Domain geometry and runtime imports are an explicit legacy
adapter at their canonical module paths.

## Build and deployment contributions

The application entry is `main.js`. The core host package has no renderer:
`packages/render-three/BrowserHost.js` owns one renderer and `setAnimationLoop`,
shared with `apps/core-empty/browser.js`; the app's selected module registers
the simulation system in the generic host. Primary render, locomotion, collision
frame boundaries and auxiliary vehicle cameras share that loop. Native XR head
poses are never written; locomotion changes the rig. The inherited camera feed
has one bounded auxiliary world pass per update, shared by front and rear.
The public cab opts into `lightweightCab` with a native `VehicleFacilityView`:
its overhead map reuses the actual floor and equipment geometry in a bounded
display scene (up to 320 meshes on desktop, 160 on Quest), without a second full-world render. Initial
GPU work is warmed during loading; map updates cap at 2 Hz on desktop and 1 Hz
on Quest, with no multisampling. Desktop inspection/rear cameras require an
explicit C or Shift+R request. Boarding returns to the native overhead map. Advisory
route sweeps are omitted in this free-play lesson; actual driving and native
pickup/drop validation remain active. Other scenes keep their automatic views.

The static allowlist in `tooling/deploy/verify-public.cjs` covers the two
read-only snapshots, thumbnails, reduced catalogue, shared renderer and
per-scene bundles. The museum brings its local models, audio and textures.
Only the selected scene starts a renderer. Warehouse prefabs and flooring are procedural.
CollisionWorld can use its synchronous geometry tree; this app does not invoke
the optional worker-preparation APIs. CAD/optimizer workers do not belong in its
artifact. Preserve the repository's Three r112 instancing compatibility loader
in the public compilation, with one Three realm shared across core adapters.

`config.js` contains public deployment addresses, never secrets. `apiOrigin`
or `workspaceURL` points the sign-in link to the authenticated service. Without
configuration the link explains how to obtain private access. On static hosting the demos make no API requests and keep no project or account state in browser storage.
Relative scene paths support a Pages subdirectory. The private workspace and
its examples are independent server/authenticated contributions.

## Verification

`node apps/public-viewer/tests/runtime.cjs` exercises the actual selected JSON,
geometry, collision world, robot cycle, stopped receiving belt and physical
fork pickup with the same pallet entry, four units and 33 kg. It verifies
snapshot immutability, restart and disposal. Browser QA must run against the
packaged artifact and its exact bundle hash, assert an empty API/telemetry/model
request list, check desktop/mobile and capture real WebGL screenshots. Emulated
XR inputs do not replace a physical Quest test.

## Contained failures in the public demo

Optional monitors, equipment-study prompts, lighting, visual indicators and the
inspection camera have separate error guards. A failing display waits one
second before retrying and disables itself after three consecutive failures;
physics and the remaining controls continue. Equipment selection also skips
its hidden desktop raycast while the operator is in the cab, in XR or using a
dialog.

A critical simulation error first neutralizes input and pauses material flow.
After 500 ms the disposable demonstration restarts from its authored inventory;
it never retries a partially executed physics step. An occupied cab is mounted
again with neutral controls and its authored parking brake. This discards the
current demo progress. A second critical error within 30 seconds stays paused
with **Menú → Reiniciar** available, avoiding a continuous restart loop.

`smartTwinViewer.getStats()` retains `lastFailure`, recovery attempt counts and
optional `displayErrors`, even after automatic recovery. Browser QA in
`tooling/qa/public-frame-recovery.cjs` injects optional and critical errors into
the exact compiled artifact under native RAF, verifies automatic recovery,
bounded retries, real menu recovery and subsequent carton/pallet custody.
`--hardware` selects the Windows D3D11 backend. These injected failures are
regression coverage, not a reproduction of a user-reported exception.

The reported `Función de objeto no compatible: pallet` was traced to a runtime
cargo specification overwriting the product behavior discriminator. Native
product meshes now keep `type: product` and retain their cargo kind in
`productType`. Study selection ignores meshes outside the authored document
before reading their behaviors, including runtime pallet ancestry. The native
regression and compiled browser QA exercise this read without moving cargo or
silently weakening authored behavior validation.

## VR entry and hydraulic controls

The top navigation always shows **Realidad virtual** while a scene is open.
A compatible browser requests `immersive-vr` directly from that user action.
Without a detected headset, the same action opens instructions and a support
recheck; it does not fake a session. HTTPS, browser support, permissions and a
connected visor are required for actual immersive entry. Retry, end-session,
optional hands and local-floor fallback continue through the shared VRButton.

The generic hydraulic bank follows the user's forklift photographs, rather
than verified OEM drawings. In the existing metre-scale cab, the operator
faces +Z and right is -X. The pivots sit on the forward right console; inclined
stems bring rounded handles rearward beside the rim. Narrow variants use an
additional row to retain spacing. Each visible knob and its XR grip share
the same pivot. Feature-specific channels, neutral return, steering/seat
frames, forks, load contact envelopes and TCP remain functional. Compact
pictograms are placed separately under the corresponding lever.

`tooling/qa/public-xr-cab.cjs` verifies exact artifact hashes, desktop/mobile
header visibility, compatibility help/input cleanup, an emulated permission
rejection, and assembled/isolated/exploded views of the same native machine.
`--baseline` captures the preceding public model before deployment. Native
cab tests exercise actual hydraulic movement from adapted controller/hand
poses. A physical headset run is still separate from these checks.

Physical controls also accept native mouse and multi-touch events against
the visible meshes. Pointer capture keeps a drag active outside the knob;
release, cancellation, blur, menus, tracking loss and unmount neutralize it.
Camera look is suspended only while that contact owns a cab control. A second
touch can operate a different lever; ownership cannot be stolen. Keyboard,
calibrated gamepad/wheel inputs, XR grips and measured hand pinches retain the
same runtime paths. Lever and pedal presentation follows actual input from
all these sources.

The photo-guided grips use small rounded lathe profiles, 11 mm steel stems
and inclined ribbed bellows. The standard electric cab identifies elevation,
tilt and side shift as 1/2/3. A rim spinner and actual horn, ignition/start,
lights, parking, emergency and separate reset controls are connected to
existing runtime commands. Ignition cannot bypass an emergency; reset never
starts the vehicle. Two existing pedals accept held input, with keyboard or
stick reverse retained. This electric variant has no simulated clutch/manual
gearbox or turn-signal circuit, so those controls from the reference are not
added as decorative buttons. No source contact geometry or fork TCP changes.

`tests/framework/vehicle-physical-controls.test.mjs` covers native picking,
mouse/touch cancellation, simultaneous touches, keyboard/external visual
feedback, pedal input, and controller/hand commands while stopped, including
emergency/reset/start sequencing. Cab labels share one atlas capped at
1024×512 for the expanded controls. Headset tracking and physical headset FPS
remain outside the claims of software-adapter tests.

The public lesson enables the existing rig-aware native render banks and
actor-local immutable microfinish sharing. Standalone headset auto quality
starts at Economy and caps at Balanced; dynamic shadows and architectural
microrelief are omitted on that device profile. The public browser host also
retires old GPU handles and ends an invalid XR session on actual context loss.
See `docs/public-headset-stability.md` for the before/after measurements,
recovery tests and physical-headset limitations.

Cab labels, world panels and the schematic are prepared before entering XR and
reused through boarding cycles. On standalone headsets, the schematic and direct
head view replace auxiliary world cameras, and advisory route sweeps stay out of
the immersive frame. Physical controls and runtime pickup/drop validation remain
active. See the Quest boarding measurements in the same stability document.
