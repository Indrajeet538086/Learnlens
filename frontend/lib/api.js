// helper for calling the NestJS backend (cookies are httpOnly)

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function send(path, options) {
  return fetch("/api" + path, {
    method: options.method,
    headers: options.headers,
    body: options.body,
    credentials: "include",
  });
}

async function readError(res) {
  const data = await res.json().catch(() => null);
  let message = "Something went wrong, please try again";
  if (res.status === 429) {
    message = "Too many requests, please wait a minute";
  } else if (data && typeof data.message === "string") {
    message = data.message;
  } else if (data && Array.isArray(data.message)) {
    message = data.message[0]; // validation errors come as a list
  }
  return new ApiError(message, res.status);
}

export async function api(path, method = "GET", body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }

  let res = await send(path, options);

  // access token expired: refresh it and try once more
  if (res.status === 401 && !path.startsWith("/auth/")) {
    const refreshed = await send("/auth/refresh", { method: "POST" });
    if (refreshed.ok) {
      res = await send(path, options);
    }
  }

  if (!res.ok) {
    throw await readError(res);
  }
  return res.json();
}
