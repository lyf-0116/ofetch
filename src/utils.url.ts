/* eslint-disable unicorn/prefer-at */
export type QueryValue =
  | string
  | number
  | boolean
  | QueryValue[]
  | Record<string, any>
  | null
  | undefined;
export type QueryObject = Record<string, QueryValue | QueryValue[]>;

/**
 * Joins the given base URL and path, ensuring that there is only one slash between them.
 */
export function joinURL(base?: string, path?: string): string {
  if (!base || base === "/") {
    return path || "/";
  }

  if (!path || path === "/") {
    return base || "/";
  }

  const baseHasTrailing = base[base.length - 1] === "/";
  const pathHasLeading = path[0] === "/";
  if (baseHasTrailing && pathHasLeading) {
    return base + path.slice(1);
  }

  if (!baseHasTrailing && !pathHasLeading) {
    return `${base}/${path}`;
  }

  return base + path;
}

/**
 * Adds the base path to the input path, if it is not already present.
 *
 * Paths are matched by segment rather than by raw string prefix, and absolute
 * inputs are only considered to already include the base when their host and
 * path match. This prevents inputs such as `/apiary` or
 * `https://api.example.com.attacker.com` from bypassing the base URL.
 */
export function withBase(input = "", base = ""): string {
  if (!base || base === "/") {
    return input;
  }

  const baseParts = parseURLParts(base);
  const inputParts = parseURLParts(input);

  const alreadyBased = inputParts.absolute
    ? baseParts.absolute &&
      inputParts.host === baseParts.host &&
      pathIncludesBase(inputParts.pathname, baseParts.pathname)
    : pathIncludesBase(inputParts.pathname, baseParts.pathname);

  if (alreadyBased) {
    let origin = "";
    let pathname = inputParts.pathname;
    if (inputParts.absolute) {
      origin = inputParts.origin;
    } else if (baseParts.absolute) {
      origin = baseParts.origin;
      if (pathname && !pathname.startsWith("/")) {
        pathname = "/" + pathname;
      }
    }
    const search = mergeSearch(baseParts.search, inputParts.search);
    const hash = inputParts.hash || baseParts.hash;
    return origin + pathname + search + hash;
  }

  if (inputParts.absolute) {
    if (!baseParts.search && !baseParts.hash) {
      return joinURL(baseJoinString(baseParts), input);
    }
    const path = joinBasePath(baseParts, inputParts.pathname);
    const search = mergeSearch(baseParts.search, inputParts.search);
    const hash = inputParts.hash || baseParts.hash;
    return path + search + hash;
  }

  const path = joinBasePath(baseParts, inputParts.pathname);
  const search = mergeSearch(baseParts.search, inputParts.search);
  const hash = inputParts.hash || baseParts.hash;
  return path + search + hash;
}

function withoutTrailingSlash(path?: string): string {
  if (!path || path === "/") {
    return "/";
  }

  return path[path.length - 1] === "/" ? path.slice(0, -1) : path;
}

interface URLParts {
  absolute: boolean;
  origin: string;
  host: string;
  pathname: string;
  search: string;
  hash: string;
}

const absoluteURLRE = /^[a-z][a-z\d+.-]*:\/\//i;

function parseURLParts(input: string): URLParts {
  if (absoluteURLRE.test(input)) {
    const url = new URL(input);
    return {
      absolute: true,
      origin: url.origin,
      host: url.host,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
    };
  }

  let pathname = input;
  let search = "";
  let hash = "";

  const hashIndex = pathname.indexOf("#");
  if (hashIndex !== -1) {
    hash = pathname.slice(hashIndex);
    pathname = pathname.slice(0, hashIndex);
  }

  const searchIndex = pathname.indexOf("?");
  if (searchIndex !== -1) {
    search = pathname.slice(searchIndex);
    pathname = pathname.slice(0, searchIndex);
  }

  return { absolute: false, origin: "", host: "", pathname, search, hash };
}

function pathIncludesBase(pathname: string, basePathname: string): boolean {
  const basePath = withoutTrailingSlash(basePathname);
  if (basePath === "/") {
    return true;
  }
  if (!pathname.startsWith(basePath)) {
    return false;
  }
  const nextChar = pathname[basePath.length];
  return nextChar === undefined || nextChar === "/";
}

function baseJoinString(parts: URLParts): string {
  const basePath =
    parts.pathname === "/" ? "" : withoutTrailingSlash(parts.pathname);
  return (parts.absolute ? parts.origin : "") + basePath;
}

function joinBasePath(parts: URLParts, pathname: string): string {
  const basePath = withoutTrailingSlash(parts.pathname);
  const path = joinURL(basePath, pathname);
  return parts.absolute ? parts.origin + path : path;
}

function mergeSearch(baseSearch: string, inputSearch: string): string {
  if (!baseSearch) {
    return inputSearch;
  }
  if (!inputSearch) {
    return baseSearch;
  }

  const searchParams = new URLSearchParams(baseSearch.slice(1));
  const inputParams = new URLSearchParams(inputSearch.slice(1));
  const replaced = new Set<string>();
  for (const [key, value] of inputParams) {
    if (replaced.has(key)) {
      searchParams.append(key, value);
    } else {
      replaced.add(key);
      searchParams.set(key, value);
    }
  }

  const search = searchParams.toString();
  return search ? `?${search}` : "";
}

/**
 * Returns the URL with the given query parameters. If a query parameter is undefined, it is omitted.
 */
export function withQuery(input: string, query?: QueryObject): string {
  if (!query || Object.keys(query).length === 0) {
    return input;
  }

  const searchIndex = input.indexOf("?");

  if (searchIndex === -1) {
    const normalizedQuery = Object.entries(query)
      .filter(([, value]) => value !== undefined)
      .flatMap(([key, value]) => {
        if (Array.isArray(value)) {
          return value.map((item) => [key, normalizeQueryValue(item)]);
        }

        return [[key, normalizeQueryValue(value)]];
      });
    const searchParams = new URLSearchParams(normalizedQuery);
    const queryString = searchParams.toString();
    return queryString ? `${input}?${queryString}` : input;
  }

  const searchParams = new URLSearchParams(input.slice(searchIndex + 1));
  const base = input.slice(0, searchIndex);

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) {
      searchParams.delete(key);
    } else if (Array.isArray(value)) {
      // Replace existing values (like `set` for scalars) so re-applying the
      // same query options is idempotent, including across retries.
      searchParams.delete(key);
      for (const item of value) {
        searchParams.append(key, normalizeQueryValue(item));
      }
    } else {
      searchParams.set(key, normalizeQueryValue(value));
    }
  }

  const queryString = searchParams.toString();
  return queryString ? `${base}?${queryString}` : base;
}

function normalizeQueryValue(value: QueryValue): string {
  if (value === null) {
    return "";
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  return String(value);
}
