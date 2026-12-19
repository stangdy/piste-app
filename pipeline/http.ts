/** Sends a request, trying again if the service is busy. */
export async function post(url: string, init: RequestInit): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      ...init,
      method: 'POST',
      headers: { 'user-agent': 'resort-data-pipeline/1.0', ...init.headers },
      signal: AbortSignal.timeout(90_000),
    })
    if (response.ok) return response.json()
    if (attempt === 4) throw new Error(`${url} answered ${response.status}: ${(await response.text()).slice(0, 300)}`)
    await new Promise((resolve) => setTimeout(resolve, attempt * 5000))
  }
}
