// API pública do motor. Plugins e aplicação importam daqui.
export { Engine, type EngineOptions, type EngineStats } from './Engine';
export { Simulation, type Plugin, type SimulationOptions } from './Simulation';
export { SoAStore } from './SoAStore';
export { MapStore } from './MapStore';
export { InstancedBatch, type TransformStore, type TransformField } from './InstancedBatch';
export { PickingService, raySphere, rayPlaneY, type PickHit, type PickProvider } from './Picking';
export type { System, Phase } from './Systems';
export type { KindDefinition } from './Kinds';
export type { EntityId, ComponentStore, EngineEvents } from './types';
export { PROFILES, classifyHardware, probeHardware, type QualityProfile, type TierName, type HardwareInfo, type TierResult } from './quality/HardwareTier';
export { AdaptiveResolution } from './quality/AdaptiveResolution';
