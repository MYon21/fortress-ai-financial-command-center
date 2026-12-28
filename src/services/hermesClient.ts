import { API_BASE_URL, IS_VERCEL_DEMO_MODE } from "../config/appMode";
import { getBackendAuthToken } from "./backendApiAdapter";

export interface CapabilityMatrixRow {
  capability: string;
  status: string;
  provider: string;
  note: string;
}

export interface CapabilitiesResponse {
  hardware: {
    os: string;
    arch: string;
    cpu_count: number;
    ram_mb: number | null;
    gpu_available: boolean;
  };
  binaries: Record<string, boolean>;
  external_transmission_disabled: boolean;
  hermes_api_url_configured: boolean;
  matrix: CapabilityMatrixRow[];
}

export interface HermesSkillInfo {
  id: string;
  name: string;
  role: string;
  allowed_tools: string[];
  write_scope: string;
}

export interface AutomationWorkflowInfo {
  id: string;
  name: string;
  cadence: string;
  cooldown_seconds: number;
  max_runs_per_day: number;
  skill_id: string;
  enabled: boolean;
  last_status: string;
  runs_today: number;
  last_error: string | null;
  active_non_cancellable: boolean;
  scheduler_backend: string;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (IS_VERCEL_DEMO_MODE) {
    throw new Error("Live backend and Hermes services are disabled in Portfolio Demo Mode.");
  }
  const headers = new Headers(init.headers);
  const token = getBackendAuthToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const res = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(typeof data?.detail === "string" ? data.detail : `HTTP ${res.status}`);
  }
  return data as T;
}

export const hermesClient = {
  getCapabilities(): Promise<CapabilitiesResponse> {
    return req<CapabilitiesResponse>("/api/v2/capabilities");
  },
  getSkills(): Promise<{ runtime: string; skills: HermesSkillInfo[] }> {
    return req("/api/v2/hermes/skills");
  },
  invokeSkill(skill_id: string, prompt: string, privacy_mode: boolean): Promise<{
    skill_name: string;
    summary: string;
    executed_tools: string[];
    runtime_mode: string;
  }> {
    return req("/api/v2/hermes/invoke", {
      method: "POST",
      body: JSON.stringify({ skill_id, prompt, privacy_mode }),
    });
  },
  listWorkflows(): Promise<{ emergency_stop_active: boolean; workflows: AutomationWorkflowInfo[] }> {
    return req("/api/v2/automation/workflows");
  },
  toggleWorkflow(workflow_id: string, enabled: boolean): Promise<{ workflow_id: string; enabled: boolean }> {
    return req(`/api/v2/automation/workflows/${encodeURIComponent(workflow_id)}/toggle`, {
      method: "POST",
      body: JSON.stringify({ enabled }),
    });
  },
  runWorkflow(workflow_id: string, idempotency_key: string): Promise<{ status: string; workflow_id: string }> {
    return req(`/api/v2/automation/workflows/${encodeURIComponent(workflow_id)}/run`, {
      method: "POST",
      body: JSON.stringify({ idempotency_key }),
    });
  },
  sendTelegramTest(title: string, body: string, include_amounts = false): Promise<{
    sent: boolean;
    status: string;
    detail?: string;
    redacted_preview: string;
  }> {
    return req("/api/v2/telegram/test", {
      method: "POST",
      body: JSON.stringify({ title, body, include_amounts }),
    });
  },
};
