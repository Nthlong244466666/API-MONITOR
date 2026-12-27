// A request's nested URL uses /workspaces for ownership, but it belongs to the
// API Requests workflow in the menu. Keep URL paths unchanged to preserve links.
export function isMenuActive(path, pathname) {
  if (path === '/') return pathname === '/';
  if (path === '/requests') {
    return (
      pathname === '/requests' || /^\/workspaces\/[^/]+\/projects\/[^/]+\/requests(?:\/|$)/.test(pathname)
    );
  }
  if (path === '/workspaces') {
    return (
      pathname === '/workspaces' ||
      (/^\/workspaces(?:\/|$)/.test(pathname) && !isMenuActive('/requests', pathname))
    );
  }
  return pathname === path || pathname.startsWith(`${path}/`);
}
