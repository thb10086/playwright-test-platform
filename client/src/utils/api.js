// API 统一请求层 - 自动注入认证 Token，统一错误处理

function getAuthHeaders() {
  const token = localStorage.getItem('token');
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function request(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { ...getAuthHeaders(), ...options.headers },
  });

  if (res.status === 401) {
    localStorage.removeItem('token');
    window.location.href = '/login';
    throw new Error('请先登录');
  }

  return res;
}

// 便捷方法：自动解析 JSON 并抛出业务错误
async function requestJSON(url, options = {}) {
  const res = await request(url, options);
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

export const api = {
  get:    (url)        => requestJSON(url),
  post:   (url, body)  => requestJSON(url, { method: 'POST',   body: JSON.stringify(body) }),
  put:    (url, body)  => requestJSON(url, { method: 'PUT',    body: JSON.stringify(body) }),
  delete: (url)        => requestJSON(url, { method: 'DELETE' }),
  // 原始请求（不自动解析 JSON，适用于需要检查 res.ok 的场景）
  raw:    request,
};
