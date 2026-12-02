export const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

export async function resizePhoto(file) {
  if (!photoTypes.includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Escolha uma imagem JPG, PNG ou WebP de até 10 MB.');
  }
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 420 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    image.close();
  }
}
