import { describe, expect, it, vi } from 'vitest';
import { subirFoto } from '../src/features/clubes/fotos.js';

const file = { type: 'image/png', size: 1234, name: 'pista.png' };
const apuntada = { id: 'f1', url: 'https://pub.r2.dev/clubes/c1/f1.png', nombre: 'pista.png', uploadUrl: 'https://r2/firmada' };

const deps = (overrides = {}) => ({
  createFoto: vi.fn().mockResolvedValue(apuntada),
  upload: vi.fn().mockResolvedValue(),
  removeFoto: vi.fn().mockResolvedValue(),
  ...overrides,
});

describe('subirFoto (clubes)', () => {
  it('apunta la foto con su tipo, tamaño y nombre, la sube a la URL firmada y la devuelve sin uploadUrl', async () => {
    const d = deps();
    await expect(subirFoto(d, 'c1', file)).resolves.toEqual({ id: 'f1', url: apuntada.url, nombre: 'pista.png' });
    expect(d.createFoto).toHaveBeenCalledWith('c1', { contentType: 'image/png', tamano: 1234, nombre: 'pista.png' });
    expect(d.upload).toHaveBeenCalledWith('https://r2/firmada', file);
    expect(d.removeFoto).not.toHaveBeenCalled();
  });

  it('si falla la subida a R2, borra la foto apuntada y devuelve el error de la subida', async () => {
    const fallo = new Error('No se pudo subir la foto');
    const d = deps({ upload: vi.fn().mockRejectedValue(fallo) });
    await expect(subirFoto(d, 'c1', file)).rejects.toBe(fallo);
    expect(d.removeFoto).toHaveBeenCalledWith('c1', 'f1');
  });

  it('si además falla el borrado, sigue devolviendo el error de la subida', async () => {
    const fallo = new Error('No se pudo subir la foto');
    const d = deps({ upload: vi.fn().mockRejectedValue(fallo), removeFoto: vi.fn().mockRejectedValue(new Error('503')) });
    await expect(subirFoto(d, 'c1', file)).rejects.toBe(fallo);
  });

  it('si el servicio no apunta la foto (límite del plan, SPACE caído), no sube nada', async () => {
    const limite = new Error('PLAN_LIMIT_EXCEEDED');
    const d = deps({ createFoto: vi.fn().mockRejectedValue(limite) });
    await expect(subirFoto(d, 'c1', file)).rejects.toBe(limite);
    expect(d.upload).not.toHaveBeenCalled();
    expect(d.removeFoto).not.toHaveBeenCalled();
  });
});
