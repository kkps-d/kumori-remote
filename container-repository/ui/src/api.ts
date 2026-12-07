export type Definition = {
  software_id: string;
  software_version: string;
  software_name: string;
  description: string;
  software_platform: string;
  execution_environment: string;
  container_image: string;
  cover_image: string;
  alternate_image: string;
  instructions: string;
  mounts: { purpose: "software" | "player"; container_path: string }[];
  launch_profile: {
    width_px: number;
    height_px: number;
    frames_per_second: number;
    quality_preset: string;
    arguments: string[];
    environment: Record<string, string>;
  };
  resource_estimates: {
    cpu_cores: number;
    memory_gib: number;
    graphics_memory_gib: number;
    installation_gib: number;
  };
};

export type SoftwareVersion = {
  definition: Definition;
  published: boolean;
  status: "unpublished" | "published" | "missing-installation";
};
export type Software = {
  software_id: string;
  active_version: string;
  versions: SoftwareVersion[];
};
export type Operation = {
  operation_id: string;
  software_id: string;
  software_version: string;
  staging_directory: string;
  status: "running" | "succeeded" | "failed" | "interrupted";
  entries_checked: number;
  error: string;
  started_at: string;
};
export type Storage = {
  available_bytes: number;
  total_bytes: number;
  software_share: {
    server: string;
    port: string;
    export_path: string;
    protocol: string;
    access: string;
    allowed_subnet: string;
  };
};

export class APIError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let csrfToken = "";
export function setCSRFToken(value: string) {
  csrfToken = value;
}

export async function request<T>(route: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  if (options.method && options.method !== "GET") headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(`/api/v1${route}`, { ...options, headers });
  const body = await response.json();
  if (!response.ok)
    throw new APIError(body.error ?? "The request failed. Retry the operation.", response.status);
  return body as T;
}

export function versionRoute(definition: Definition): string {
  return `/software/${encodeURIComponent(definition.software_id)}/versions/${encodeURIComponent(definition.software_version)}`;
}

export function blankDefinition(): Definition {
  return {
    software_id: "",
    software_version: "first",
    software_name: "",
    description: "",
    software_platform: "Windows",
    execution_environment: "Linux with Wine",
    container_image: "",
    cover_image: "",
    alternate_image: "",
    instructions: "",
    mounts: [
      { purpose: "software", container_path: "/opt/game" },
      { purpose: "player", container_path: "/home/player/profile" },
    ],
    launch_profile: {
      width_px: 1280,
      height_px: 720,
      frames_per_second: 60,
      quality_preset: "",
      arguments: [],
      environment: {},
    },
    resource_estimates: {
      cpu_cores: 0,
      memory_gib: 0,
      graphics_memory_gib: 0,
      installation_gib: 0,
    },
  };
}

export function formatBytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toLocaleString(undefined, { maximumFractionDigits: 1 })} GiB`;
}
