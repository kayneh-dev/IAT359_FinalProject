// all downloads go through here so they can't hang forever
async function download(url, type) {
  // AbortController cancels the request after 15 seconds
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error("Server returned " + response.status);
    }

    if (type === "json") {
      return await response.json();
    }
    return await response.arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

export function fetchJson(url) {
  return download(url, "json");
}

export function fetchBytes(url) {
  return download(url, "bytes");
}
