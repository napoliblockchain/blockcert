/**
 * SHA-256 of a local file, computed in the browser.
 * The file is never uploaded: only the returned hex hash is sent to the server.
 * @param {File} file
 * @returns {Promise<string>} 64 lower-case hex chars
 */
export async function sha256File(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
