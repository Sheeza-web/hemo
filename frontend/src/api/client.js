const API_ORIGIN = import.meta.env.VITE_API_URL || "http://localhost:5000";

export function getAuthToken() {
  return localStorage.getItem("hemo_token") || "";
}

export async function apiRequest(path, options = {}) {
  const { headers = {}, body, ...rest } = options;
  const token = getAuthToken();

  const mergedHeaders = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };

  const response = await fetch(`${API_ORIGIN}${path}`, {
    ...rest,
    headers: mergedHeaders,
    body: body !== undefined && typeof body !== "string" ? JSON.stringify(body) : body,
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || (data && data.success === false)) {
    const error = new Error(data?.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}
