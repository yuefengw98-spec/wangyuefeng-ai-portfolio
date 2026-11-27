// Online pages never try to contact the visitor's phone as an AI server.
export const IS_LOCAL_RUNTIME = ['127.0.0.1','localhost','[::1]'].includes(globalThis.location?.hostname || 'localhost');
const configured = globalThis.RESUME_RUNTIME_CONFIG?.apiBase;
export const BACKEND_ENABLED = IS_LOCAL_RUNTIME || (typeof configured === 'string' && !!configured.trim());
export const API_BASE = typeof configured === 'string' && configured.trim() ? configured.replace(/\/$/,'') : (IS_LOCAL_RUNTIME ? 'http://127.0.0.1:8765' : '');
export function serviceFetch(path, options) {
  if (!BACKEND_ENABLED) return Promise.reject(new Error('在线编辑与导出可用，AI 服务尚未配置。'));
  return fetch(API_BASE + path, options);
}
