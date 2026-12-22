export function storageSize(bytes: number) {
  if (!bytes) return '0 B'
  const unit = Math.min(Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024)), 5)
  return (bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB'][unit]
}
