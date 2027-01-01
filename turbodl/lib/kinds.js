// Clases de archivo según su extensión: para la carpeta de cada tipo y para filtrar.

export const KINDS = [
  ['video', 'Vídeos', 'mp4 mkv avi mov wmv webm m4v mpg mpeg ts m2ts flv 3gp vob ogv'],
  ['audio', 'Música', 'mp3 flac wav m4a aac ogg opus wma aiff aif mid'],
  ['image', 'Imágenes', 'jpg jpeg png gif webp svg bmp tif tiff heic avif psd raw cr2 nef dng'],
  ['doc', 'Documentos', 'pdf doc docx odt rtf txt md xls xlsx ods csv ppt pptx odp epub mobi azw3 cbr cbz srt'],
  ['zip', 'Comprimidos', 'zip rar 7z tar gz bz2 xz zst tgz iso img cab'],
  ['app', 'Programas', 'exe msi msix appx apk xapk bat cmd jar deb rpm dmg pkg appimage'],
  ['other', 'Otros', ''],
];

const BY_EXT = new Map(KINDS.flatMap(([id, , exts]) => exts.split(' ').filter(Boolean).map((e) => [e, id])));

export function kindOf(name) {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1].toLowerCase() || '';
  if (/^(r\d\d|z\d\d|\d{3})$/.test(ext)) return 'zip'; // las partes de un comprimido
  return BY_EXT.get(ext) || 'other';
}
