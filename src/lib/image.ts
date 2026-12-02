const MAX_SIDE = 1400;

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

/** Shrink a bill photo to a readable size (about 100-300 KB). Keeps the original if that's already smaller. */
export async function shrinkImage(file: File): Promise<string> {
    const original = await readAsDataUrl(file);
    const img = new Image();
    // onload rather than img.decode(): decode() can wait forever while the page isn't being drawn
    await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Not a readable image'));
        img.src = original;
    });
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.fillStyle = '#fff'; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const shrunk = canvas.toDataURL('image/jpeg', 0.75);
    return shrunk.length < original.length ? shrunk : original;
}
