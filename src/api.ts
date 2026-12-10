export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new Error("Sem conexão. Verifique a internet e tente de novo.");
  });
  // Sessão expirou no meio do uso: recarrega para cair na tela de login.
  if (res.status === 401 && !path.startsWith("/auth/")) location.reload();
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error ?? `erro ${res.status}`), { status: res.status });
  return data as T;
}
