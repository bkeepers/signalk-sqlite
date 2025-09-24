import { ServerAPI, Plugin } from "@signalk/server-api"
import createStore from "./store.js";

export default function (app: ServerAPI): Plugin {
  let store: ReturnType<typeof createStore>;

  return {
    id: 'history',
    name: 'Signal K History',
    description: 'Store Signal K data in a SQLite database',
    start() {
      store = createStore(app.getDataDirPath())
      // @ts-ignore-error: upstream types missing
      app.signalk.on('delta', store.onDelta)
    },
    stop() {
      // @ts-ignore-error: upstream types missing
      app.signalk.off('delta', store.onDelta);
    },
    schema: {}
  }
}
