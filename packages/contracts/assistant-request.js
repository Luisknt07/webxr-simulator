// Classify requests before offering the scene editor. Authorization for each
// individual action still belongs to the host's guarded action registry.
export function isAssistantCommand(query) {
  const text = String(query || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().replace(/^[¿¡\s]+/, '').replace(/^(?:jarvis|asistente)[,\s]+/, '')
    .replace(/^(?:por favor[,\s]+)?(?:(?:puedes|podrias|quiero que|necesito que)\s+)?/, '');
  return /^(?:abre|abrir|muestra|muestrame|mostrar|ve a|entra|selecciona|seleccionar|renombra|renombrar|mueve|mover|rota|edita|editar|modifica|modificar|cambia|cambiar|sustituye|reemplaza|ajusta|configura|agrega|anade|inserta|coloca|incluye|crea|disena|construye|propon|genera|guarda|exporta|pon|aplica|deshaz|busca|buscar|consulta|investiga|analiza|compara|grafica|resume)\b/.test(text);
}
