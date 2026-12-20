export const mapStyleUrl = import.meta.env.VITE_MAP_STYLE_URL?.trim();
export const mapAvailable = Boolean(mapStyleUrl) || import.meta.env.DEV;
