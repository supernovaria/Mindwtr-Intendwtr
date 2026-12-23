import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type IntendwtrBridge, type WindowName } from './bridge';

// The main process loads each window with ?window=triage|strip.
const windowName: WindowName = new URLSearchParams(globalThis.location.search).get('window') === 'strip' ? 'strip' : 'triage';

const bridge: IntendwtrBridge = {
  window: windowName,
  platform: process.platform,
  request: (req) => ipcRenderer.invoke(IPC.request, req),
  connection: () => ipcRenderer.invoke(IPC.connection),
  focusLimit: () => ipcRenderer.invoke(IPC.focusLimit),
  snapshot: () => ipcRenderer.invoke(IPC.snapshot),
  switchTo: (to) => ipcRenderer.invoke(IPC.switchTo, to),
  fitHeight: (height) => ipcRenderer.send(IPC.fitHeight, height),
  compactTriage: (on) => ipcRenderer.send(IPC.compactTriage, on),
  dragWindow: (phase) => ipcRenderer.send(IPC.dragWindow, phase),
  placeStrip: (mode) => ipcRenderer.invoke(IPC.placeStrip, mode),
  showMenu: (entries) => ipcRenderer.invoke(IPC.showMenu, entries),
  confirm: (q) => ipcRenderer.invoke(IPC.confirm, q),
  openInMindwtr: (taskId) => ipcRenderer.invoke(IPC.openInMindwtr, taskId),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  openLink: (url) => ipcRenderer.invoke(IPC.openLink, url),
  app: {
    settings: () => ipcRenderer.invoke(IPC.appSettings),
    setOpenAtLogin: (on) => ipcRenderer.invoke(IPC.setOpenAtLogin, on),
  },
  gcal: {
    status: () => ipcRenderer.invoke(IPC.gcalStatus),
    signIn: () => ipcRenderer.invoke(IPC.gcalSignIn),
    signOut: () => ipcRenderer.invoke(IPC.gcalSignOut),
    importCredentials: () => ipcRenderer.invoke(IPC.gcalImportCredentials),
    calendars: () => ipcRenderer.invoke(IPC.gcalCalendars),
    events: (ids, from, to) => ipcRenderer.invoke(IPC.gcalEvents, ids, from, to),
    update: (calendarId, eventId, change) => ipcRenderer.invoke(IPC.gcalUpdate, calendarId, eventId, change),
    split: (calendarId, eventId, at) => ipcRenderer.invoke(IPC.gcalSplit, calendarId, eventId, at),
    setTaskList: (calendarId, eventId, lines) => ipcRenderer.invoke(IPC.gcalSetTaskList, calendarId, eventId, lines),
  },
  calendarLinks: {
    list: () => ipcRenderer.invoke(IPC.linksList),
    add: (url) => ipcRenderer.invoke(IPC.linksAdd, url),
    remove: (id) => ipcRenderer.invoke(IPC.linksRemove, id),
    clear: () => ipcRenderer.invoke(IPC.linksClear),
    events: (from, to) => ipcRenderer.invoke(IPC.linksEvents, from, to),
  },
};

contextBridge.exposeInMainWorld('intendwtr', bridge);
