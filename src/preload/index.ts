import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Bridge, StudioEvent } from '@shared/types'

// The renderer gets exactly three capabilities. Channel names and payloads are validated in main.
const bridge: Bridge = {
  invoke: async (channel, ...args) => {
    const reply = await ipcRenderer.invoke('studio:invoke', channel, args[0])
    if (!reply.ok) throw new Error(reply.error)
    return reply.value
  },
  onEvent(listener) {
    const handler = (_: unknown, event: StudioEvent) => listener(event)
    ipcRenderer.on('studio:event', handler)
    return () => ipcRenderer.removeListener('studio:event', handler)
  },
  pathForFile: (file) => webUtils.getPathForFile(file)
}

contextBridge.exposeInMainWorld('studio', bridge)
