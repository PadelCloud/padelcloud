import { ApiError } from '../../api/errors.js';

/**
 * POST /clubes da 409 CONFLICT solo cuando el admin ya tiene un club (uno por admin). Pasa, por ejemplo,
 * si el gateway cortó por tiempo el primer intento pero clubes terminó de crearlo: el reintento lo confirma.
 */
export function clubYaDadoDeAlta(err) {
  return err instanceof ApiError && err.status === 409 && err.code === 'CONFLICT';
}
