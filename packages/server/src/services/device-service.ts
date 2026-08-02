import type { DeviceRepository } from '../database/repositories/devices.js';
import type { DeviceInfo } from '@siri-command/shared';

export class DeviceService {
  constructor(private deviceRepo: DeviceRepository) {}

  async registerDevice(device: DeviceInfo) {
    this.deviceRepo.upsert(device);
  }

  async getDevices() {
    return this.deviceRepo.findAll();
  }

  async registerLocal(platformDetails: any) {
    this.deviceRepo.upsert({
      id: 'local',
      name: 'Local Host',
      hostname: platformDetails.hostname || 'localhost',
      os: platformDetails.os,
      osVersion: platformDetails.osVersion || 'unknown',
      desktopEnvironment: platformDetails.desktopEnvironment || 'unknown',
      architecture: platformDetails.architecture || 'unknown',
      isLocal: true,
      ipAddress: '127.0.0.1',
      status: 'online',
      lastSeen: new Date().toISOString(),
      capabilities: []
    } as any);
  }
}
