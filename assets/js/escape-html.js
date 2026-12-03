/**
 * CLOVER DIGITAL — HTML Escape Utility
 * Shared sanitization function for XSS prevention
 */
function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div');
    div.textContent = str;
    // innerHTML escapes < > & but not quotes; escape those too so the value
    // is safe inside double-quoted attributes (value="…", oninput handlers).
    return div.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
