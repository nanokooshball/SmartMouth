/* Smart Mouth — connection layer shared by the TV screen and the phone buzzers.
   Normal mode: phones talk to the TV directly (WebRTC) using the free PeerJS service
   to find each other. Test mode (?local=1): tabs in the same browser talk via
   BroadcastChannel, so you can try the game on one computer with no phones. */
(function (global) {
  'use strict';
  var PREFIX = 'smartmouth-trivia-v1-';
  function wantLocal() { return new URLSearchParams(location.search).has('local'); }
  function peerAvailable() { return typeof global.Peer === 'function'; }
  function rid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function call(fn) { if (typeof fn === 'function') fn.apply(null, [].slice.call(arguments, 1)); }

  /* ---------------- TV side ---------------- */
  function Host(room, handlers) {
    this.room = room; this.h = handlers || {}; this.conns = new Map(); this.dead = false;
    this.mode = (wantLocal() || !peerAvailable()) ? 'local' : 'peer';
    this.start();
  }
  Host.prototype.start = function () {
    var self = this;
    if (this.mode === 'local') {
      this.bc = new BroadcastChannel(PREFIX + this.room);
      this.bc.onmessage = function (e) {
        var m = e.data; if (!m || m.to !== 'host' || !m.from) return;
        self.conns.set(m.from, true); call(self.h.onMessage, m.from, m.msg);
      };
      setTimeout(function () { call(self.h.onReady); }, 0);
      return;
    }
    var peer = this.peer = new Peer(PREFIX + this.room, { debug: 1 });
    peer.on('open', function () { call(self.h.onReady); });
    peer.on('connection', function (conn) {
      conn.on('open', function () { self.conns.set(conn.peer, conn); });
      conn.on('data', function (d) {
        if (self.conns.get(conn.peer) !== conn) self.conns.set(conn.peer, conn);
        call(self.h.onMessage, conn.peer, d);
      });
      var gone = function () {
        if (self.conns.get(conn.peer) === conn) { self.conns.delete(conn.peer); call(self.h.onLeave, conn.peer); }
      };
      conn.on('close', gone); conn.on('error', gone);
    });
    peer.on('disconnected', function () {
      if (self.dead) return;
      setTimeout(function () { try { if (!peer.destroyed) peer.reconnect(); } catch (e) {} }, 1000);
    });
    peer.on('error', function (err) { call(self.h.onError, err || {}); });
  };
  Host.prototype.send = function (id, msg) {
    if (this.dead || !id) return;
    if (this.mode === 'local') { this.bc.postMessage({ to: id, from: 'host', msg: msg }); return; }
    var c = this.conns.get(id);
    if (c && c.open) { try { c.send(msg); } catch (e) {} }
  };
  Host.prototype.destroy = function () {
    this.dead = true;
    try { if (this.bc) this.bc.close(); } catch (e) {}
    try { if (this.peer) this.peer.destroy(); } catch (e) {}
  };

  /* ---------------- Phone side ---------------- */
  function Client(room, handlers) {
    this.room = room; this.h = handlers || {}; this.dead = false; this.open = false; this.id = rid();
    this.mode = (wantLocal() || !peerAvailable()) ? 'local' : 'peer';
    this.connect();
  }
  Client.prototype.connect = function () {
    var self = this;
    if (this.dead) return;
    if (this.mode === 'local') {
      if (!this.bc) {
        this.bc = new BroadcastChannel(PREFIX + this.room);
        this.bc.onmessage = function (e) {
          var m = e.data; if (!m || m.from !== 'host' || m.to !== self.id) return;
          call(self.h.onMessage, m.msg);
        };
      }
      this.open = true; setTimeout(function () { call(self.h.onOpen); }, 0);
      return;
    }
    if (!this.peer || this.peer.destroyed) {
      var peer = this.peer = new Peer({ debug: 1 });
      peer.on('open', function () { self.dial(); });
      peer.on('error', function (err) {
        if (self.dead) return;
        var t = err && err.type;
        call(self.h.onStatus, t === 'peer-unavailable' ? 'noroom' : 'error', t);
        self.retry(3000);
      });
      peer.on('disconnected', function () {
        if (self.dead) return;
        setTimeout(function () { try { if (!peer.destroyed) peer.reconnect(); } catch (e) {} }, 1000);
      });
    } else if (this.peer.open) {
      this.dial();
    } else if (this.peer.disconnected) {
      try { this.peer.reconnect(); } catch (e) {}
      this.retry(3000);
    } else {
      this.retry(2000);
    }
  };
  Client.prototype.dial = function () {
    var self = this;
    if (this.dead || (this.conn && this.conn.open)) return;
    var conn = this.peer.connect(PREFIX + this.room, { reliable: true });
    this.conn = conn;
    var to = setTimeout(function () {
      if (!conn.open && self.conn === conn) { try { conn.close(); } catch (e) {} self.conn = null; self.retry(500); }
    }, 9000);
    conn.on('open', function () {
      clearTimeout(to); if (self.conn !== conn) return;
      self.open = true; call(self.h.onOpen);
    });
    conn.on('data', function (d) { if (self.conn === conn) call(self.h.onMessage, d); });
    var gone = function () {
      clearTimeout(to); if (self.conn !== conn) return;
      var was = self.open; self.open = false; self.conn = null;
      if (was) call(self.h.onClose);
      self.retry(1500);
    };
    conn.on('close', gone); conn.on('error', gone);
  };
  Client.prototype.retry = function (ms) {
    var self = this; if (this.dead) return;
    clearTimeout(this.rt); this.rt = setTimeout(function () { self.connect(); }, ms);
  };
  Client.prototype.ensure = function () { if (!this.open) this.connect(); };
  Client.prototype.send = function (msg) {
    if (this.dead) return;
    if (this.mode === 'local') { this.bc.postMessage({ to: 'host', from: this.id, msg: msg }); return; }
    if (this.conn && this.conn.open) { try { this.conn.send(msg); } catch (e) {} }
  };
  Client.prototype.destroy = function () {
    this.dead = true; clearTimeout(this.rt);
    try { if (this.bc) this.bc.close(); } catch (e) {}
    try { if (this.peer) this.peer.destroy(); } catch (e) {}
  };

  global.GameNet = { Host: Host, Client: Client, PREFIX: PREFIX };
})(window);
