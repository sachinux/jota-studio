// Browser-only file helpers. Pure text in, file out. Nothing leaves the machine.

export function downloadText(filename, text, mime) { downloadBlob(filename, new Blob([text], { type: mime })); }

export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeName(name) {
  return String(name).trim().replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'jota';
}

export function readFileText(file, maxBytes = 5e6) {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) { reject(new Error('File is larger than 5 MB')); return; }
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read file'));
    r.readAsText(file);
  });
}
