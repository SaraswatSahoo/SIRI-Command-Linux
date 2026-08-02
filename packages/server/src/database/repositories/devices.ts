import type { Database } from 'better-sqlite3';
import type { DeviceInfo } from '@siri-command/shared';

export class DeviceRepository {
  constructor(private db: Database) {}

  upsert(device: DeviceInfo) {
    const stmt = this.db.prepare(
      `INSERT INTO devices (id, name, hostname, os, os_version, desktop_env, architecture, ip_address, tailscale_ip, status, last_seen, capabilities_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
       status = excluded.status, last_seen = excluded.last_seen`
    );
    stmt.run(
      device.id, device.name, device.hostname, device.os, device.osVersion,
      device.desktopEnvironment, device.architecture, device.ipAddress, device.tailscaleIp || null,
      device.status, device.lastSeen, JSON.stringify(device.capabilities)
    );
  }

  findAll() {
    return this.db.prepare(`SELECT * FROM devices`).all();
  }
}
