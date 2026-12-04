// Classify requests before offering the scene editor. Authorization for each
// individual action still belongs to the host's guarded action registry.
export function assistantRequestText(query) {
  return String(query || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[¿¡?!]/g,'').trim()
    .replace(/^(?:(?:jarvis|asistente|por favor|(?:me |le )?(?:puedes|podrias)|(?:quiero|necesito) que)[,\s]+)+/,'')
    .replace(/(?:,\s*|\s+)por favor[.,\s]*$/,'').replace(/[.,\s]+$/,'');
}
export function isAssistantCommand(query) {
  const text = assistantRequestText(query);
  return /^(?:abre|abrir|muestra|muestrame|mostrar|ve a|entra|selecciona|seleccionar|renombra|renombrar|mueve|mover|rota|edita|editar|modifica|modificar|cambia(?:r|lo|la|me)?|cambies|sustituy[ea]s?|sustituir|reemplaz(?:a|ar)|reemplace[s]?|confirma(?:r)?|confirmo|ajusta|configura|agrega|anade|inserta|coloca|incluye|crea|disena|construye|propon|genera|guarda|exporta|pon|aplica|deshaz|busca|buscar|consulta|investiga|analiza|compara|grafica|resume)\b/.test(text);
}
