/**
 * Sube una foto del club en dos pasos: el servicio la apunta en el club y da una URL prefirmada de R2,
 * y el navegador sube el fichero a esa URL. Si la subida falla, borra la foto apuntada: si no, se
 * quedaría en el club una foto que no carga y que cuenta para el límite `maxFotos` del plan.
 */
export async function subirFoto({ createFoto, upload, removeFoto }, clubId, file) {
  const { uploadUrl, ...foto } = await createFoto(clubId, { contentType: file.type, tamano: file.size, nombre: file.name });
  try {
    await upload(uploadUrl, file);
  } catch (err) {
    // Si tampoco se puede borrar, queda en el club con una url que no carga: el panel no la muestra hasta
    // que el admin recarga, y entonces la puede borrar a mano
    await removeFoto(clubId, foto.id).catch(() => {});
    throw err;
  }
  return foto;
}
