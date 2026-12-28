import type { CloudGenPurpose, CloudGenLander } from '../types';
export async function loadCloudGenLander(purpose:CloudGenPurpose):Promise<CloudGenLander>{switch(purpose){
case 'memory-extract': case 'memory-compress': case 'memory-digest':return (await import('../../memoryPalace/cloudMemory')).lander;
case 'schedule':return (await import('./schedule')).lander;case 'persona-sim':return (await import('./personaSim')).lander;case 'dream':return (await import('./dream')).lander;}}
