import "react-native-get-random-values";
import { Buffer } from "buffer";
import { registerRootComponent } from "expo";
import App from "./src/App";

if (typeof globalThis.Buffer === "undefined") {
  globalThis.Buffer = Buffer;
}

registerRootComponent(App);
