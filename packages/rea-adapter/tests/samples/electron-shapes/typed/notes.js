"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.Notes = void 0;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
const electron_store_1 = __importDefault(require("electron-store"));
class Notes {
    file;
    texts = [];
    settings;
    constructor(file) {
        this.file = file;
        this.settings = new electron_store_1.default();
    }
    async save(text) {
        this.texts.push(text);
        await this.flush();
        return (0, node_crypto_1.randomUUID)();
    }
    theme() {
        return this.settings.get('theme');
    }
    async flush() {
        await node_fs_1.promises.writeFile(this.file, JSON.stringify(this.texts));
    }
}
exports.Notes = Notes;
