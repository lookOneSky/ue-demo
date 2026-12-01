// Demo JSON channel and optional WebAssembly module bridge.
import createGuid from "../components/lib/guid.js";

const messageClass = "CustomMessage";
const messagePrefix = "DasWebAssembly.";

function isValidJson(json) {
    if (typeof json !== "string") {
        return false;
    }
    try {
        JSON.parse(json);
        return true;
    } catch {
        return false;
    }
}

export function createViewerJsonChannel(viewer) {
    const stream = viewer.stream;
    const responses = stream || viewer;

    function sendJsonMessage(messageName, json) {
        if (typeof messageName !== "string" || !messageName || messageName.includes("\0") || !isValidJson(json)) {
            return false;
        }

        try {
            const message = {
                class: messageClass,
                function: "MessageFromWeb",
                commandID: createGuid(),
                param: { messageName: messagePrefix + messageName, message: json },
            };
            // UIInteraction stores the serialized string length as uint16.
            if (stream && JSON.stringify(message).length > 0xffff) {
                return false;
            }
            return viewer.sendMessage(message) !== false;
        } catch {
            return false;
        }
    }

    function subscribe(onMessage) {
        const listenerId = `DasJsonMessage-${createGuid()}`;
        let fragments = null;
        const resetFragments = () => {
            fragments = null;
        };

        stream?.addEventListener("webRtcDisconnected", resetFragments);
        viewer.events?.addEventListener("disconnect", resetFragments);
        viewer.events?.addEventListener("dispose", resetFragments);
        responses.addResponseEventListener(listenerId, (response) => {
            if (typeof response !== "string") {
                return;
            }
            let json = response;
            if (fragments === null && response.startsWith("BEGIN{")) {
                fragments = "";
                json = response.slice(5);
            }
            if (fragments !== null) {
                fragments += json;
                if (!fragments.endsWith("}END")) {
                    return;
                }
                json = fragments.slice(0, -3);
            }

            resetFragments();
            let message;
            try {
                message = JSON.parse(json);
            } catch {
                return;
            }

            if (message?.class !== messageClass || message.function !== "emitMessage" ||
                typeof message.messageName !== "string" || !message.messageName.startsWith(messagePrefix) ||
                message.messageName.length === messagePrefix.length || !isValidJson(message.message)) {
                return;
            }

            try {
                onMessage(message.messageName.slice(messagePrefix.length), message.message);
            } catch (error) {
                console.error("DasPixel JSON message handler failed", error);
            }
        });

        return () => {
            responses.removeResponseEventListener(listenerId);
            stream?.removeEventListener("webRtcDisconnected", resetFragments);
            viewer.events?.removeEventListener("disconnect", resetFragments);
            viewer.events?.removeEventListener("dispose", resetFragments);
        };
    }

    return { sendJsonMessage, subscribe };
}

export { createViewerJsonChannel as createPixelStreamingJsonChannel };

// Import das_pixel.send_json_message and export memory and the three das_pixel_* functions below.
// Names and JSON use UTF-8 pointer/byte-length pairs. Incoming memory is valid during the callback.
export function createWasmJsonBridge(channel) {
    const encoder = new TextEncoder();
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    let wasmExports;
    let unsubscribe;

    function sendJsonMessage(namePointer, nameLength, jsonPointer, jsonLength) {
        if (!wasmExports) {
            return 0;
        }

        try {
            const buffer = wasmExports.memory.buffer;
            const name = decoder.decode(new Uint8Array(buffer, namePointer >>> 0, nameLength >>> 0));
            const json = decoder.decode(new Uint8Array(buffer, jsonPointer >>> 0, jsonLength >>> 0));
            return channel.sendJsonMessage(name, json) ? 1 : 0;
        } catch {
            return 0;
        }
    }

    function attach(instance) {
        const exports = instance.exports;
        if (!(exports.memory instanceof WebAssembly.Memory) ||
            typeof exports.das_pixel_alloc !== "function" ||
            typeof exports.das_pixel_free !== "function" ||
            typeof exports.das_pixel_on_json_message !== "function") {
            throw new TypeError("Missing required DasPixel WebAssembly exports");
        }

        dispose();
        unsubscribe = channel.subscribe((messageName, json) => {
            const nameBytes = encoder.encode(messageName);
            const jsonBytes = encoder.encode(json);
            const length = nameBytes.length + jsonBytes.length;
            const pointer = exports.das_pixel_alloc(length) >>> 0;
            if (!pointer) {
                throw new RangeError("DasPixel WebAssembly allocation failed");
            }

            try {
                // Allocation may have grown memory and detached the old buffer.
                const bytes = new Uint8Array(exports.memory.buffer, pointer, length);
                bytes.set(nameBytes);
                bytes.set(jsonBytes, nameBytes.length);
                exports.das_pixel_on_json_message(pointer, nameBytes.length, pointer + nameBytes.length, jsonBytes.length);
            } finally {
                exports.das_pixel_free(pointer, length);
            }
        });
        wasmExports = exports;
    }

    function dispose() {
        unsubscribe?.();
        unsubscribe = undefined;
        wasmExports = undefined;
    }

    return {
        imports: { das_pixel: { send_json_message: sendJsonMessage } },
        attach,
        dispose,
    };
}
