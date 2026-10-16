// Product photos are served through Cloudinary transformations: resized,
// compressed, in the best format for the browser, and with photo metadata
// (such as GPS location) stripped. Other URLs are returned unchanged.
export function imageUrl(url, { width, height, crop = 'limit' } = {}) {
  if (!url || !url.includes('res.cloudinary.com') || !url.includes('/upload/')) return url;
  const t = ['f_auto', 'q_auto', `c_${crop}`, width && `w_${width}`, height && `h_${height}`].filter(Boolean).join(',');
  return url.replace('/upload/', `/upload/${t}/`);
}
