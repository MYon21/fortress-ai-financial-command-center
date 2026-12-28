# Component Inventory — FORTRESS FINANCIAL Phase 1

## Core Layout & Shared Controls

| Component | File | Purpose |
| --- | --- | --- |
| `AppShell` | `src/components/AppShell.tsx` | Chamfered top bar, 20-workspace drawer, emergency banner, persistent voice footer |
| `MentorSphere` | `src/components/MentorSphere.tsx` | Interactive Canvas sphere with 3 animated elliptical orbits, particles, reduced-motion support |
| `VoiceWaveform` | `src/components/VoiceWaveform.tsx` | Real-amplitude audio waveform visualizer |
| `HealthGauge` | `src/components/HealthGauge.tsx` | Glowing circular SVG gauge for Financial Health Score |
| `VoiceSettingsModal` | `src/components/VoiceSettingsModal.tsx` | Shared mic, voice, accent (`en-GB`/`en-US`), speed, volume, PTT, and privacy modal |

## State & Service Modules

| Module | File | Purpose |
| --- | --- | --- |
| `FinanceContext` | `src/context/FinanceContext.tsx` | Global household state, computed totals, actions, server status |
| `VoiceContext` | `src/context/VoiceContext.tsx` | Shared `VoiceController` implementation (Live WS, TTS WAV, browser fallback) |
| `apiAdapter` | `src/services/apiAdapter.ts` | Replaceable backend contract |
| `mockApiAdapter` | `src/services/mockApiAdapter.ts` | Local-first `localStorage` implementation |
| `mockData` | `src/services/mockData.ts` | Fictional Carter Family Household fixtures |
| `formatters` | `src/utils/formatters.ts` | Currency formatting, privacy masking, health score math, CSV export |
| `server.ts` | `server.ts` | Express + Vite server with `/api/status`, `/api/mentor/chat`, `/api/tts`, `WS /live` |

## 20 Functional Workspaces

1. Command Center (`src/workspaces/CommandCenterWorkspace.tsx`)
2. Transactions (`src/workspaces/CoreFinanceWorkspaces.tsx`)
3. Budget Management (`src/workspaces/CoreFinanceWorkspaces.tsx`)
4. Bills and Calendar (`src/workspaces/CoreFinanceWorkspaces.tsx`)
5. Debt Management (`src/workspaces/PlanningWorkspaces.tsx`)
6. Savings Goals (`src/workspaces/PlanningWorkspaces.tsx`)
7. Credit Management (`src/workspaces/PlanningWorkspaces.tsx`)
8. Paycheck Allocation (`src/workspaces/PlanningWorkspaces.tsx`)
9. Financial Early Warning (`src/workspaces/PlanningWorkspaces.tsx`)
10. Financial Digital Twin (`src/workspaces/WealthWorkspaces.tsx`)
11. Smart Purchase Advisor (`src/workspaces/WealthWorkspaces.tsx`)
12. Financial Action Center / 7-Column Kanban (`src/workspaces/KanbanWorkspace.tsx`)
13. AI Financial Mentor (`src/workspaces/MentorWorkspace.tsx`)
14. Financial Learning Academy (`src/workspaces/OperationsWorkspaces.tsx`)
15. Wealth Builder (`src/workspaces/WealthWorkspaces.tsx`)
16. Retirement Planning (`src/workspaces/WealthWorkspaces.tsx`)
17. Net Worth (`src/workspaces/WealthWorkspaces.tsx`)
18. Hermes Agent Operations (`src/workspaces/OperationsWorkspaces.tsx`)
19. Approvals (`src/workspaces/OperationsWorkspaces.tsx`)
20. Security, Imports, Exports and Settings (`src/workspaces/OperationsWorkspaces.tsx`)
