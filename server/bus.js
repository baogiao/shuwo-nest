import { EventEmitter } from 'node:events';

// 极简事件总线：HTTP 层 / 定时任务 发事件，WS 层订阅后推给在线用户
export const bus = new EventEmitter();
bus.setMaxListeners(50);