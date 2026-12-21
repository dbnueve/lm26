import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useMp2Socket } from "./useMp2Socket";

test("probes stop on timeout, ignore a stale hello and reconnect once", () => {
  const original = window.WebSocket;
  const sockets = [];
  const root = createRoot(document.createElement("div"));
  const events = jest.fn();
  let current;
  function Probe() {
    current = useMp2Socket("one", "test-token", events);
    return null;
  }
  window.WebSocket = class {
    static OPEN = 1;
    readyState = 1;
    send = jest.fn();
    close = jest.fn();
    constructor() { sockets.push(this); }
    receive(event) { this.onmessage({ data: JSON.stringify({ event }) }); }
  };
  global.IS_REACT_ACT_ENVIRONMENT = true;
  jest.useFakeTimers();
  try {
    act(() => root.render(<Probe />));
    expect(current.connected).toBe(false);
    act(() => sockets[0].receive("hello"));
    expect(current.connected).toBe(true);
    act(() => {
      jest.advanceTimersByTime(35);
      sockets[0].receive("pong");
    });
    expect(current.latency).toBe(35);
    act(() => jest.advanceTimersByTime(61000));
    expect(sockets[0].close).toHaveBeenCalledTimes(1);
    expect(sockets).toHaveLength(2);
    act(() => sockets[0].receive("hello"));
    expect(current.connected).toBe(false);
    act(() => sockets[1].receive("hello"));
    expect(current.connected).toBe(true);
    expect(events).toHaveBeenCalledTimes(2);
  } finally {
    act(() => root.unmount());
    window.WebSocket = original;
    jest.useRealTimers();
    delete global.IS_REACT_ACT_ENVIRONMENT;
  }
});
