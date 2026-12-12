import { createApp } from "../backend/app.js";
import { loadConfig } from "../backend/config.js";
import { createStore } from "../backend/store.js";

const config = loadConfig();

export default createApp({ config, store: createStore(config) });
