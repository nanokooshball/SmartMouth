/* Smart Mouth — connection layer shared by the TV screen and the phone buzzers.

   Normal mode: the TV and the phones each connect OUT to a free public message
   relay (MQTT over secure WebSockets), the way a chat app works. Nothing has to
   connect directly between devices, so it works on home Wi-Fi, cellular data,
   and most guest networks. The TV listens on several relays at once; phones try
   them in turn until they find the TV.

   Test mode (?local=1): tabs in the same browser talk to each other directly,
   so you can try the game on one computer with no phones.

   Privacy note: the relays are public test servers. Only player names, answers
   and scores pass through them — nothing personal. */
(function (global) {
  'use strict';
  var PREFIX = 'smartmouth-trivia/v2/';
  var BROKERS = global.SMARTMOUTH_BROKERS || [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
  ];
  function qs() { return new URLSearchParams(location.search); }
  function wantLocal() { return qs().has('local'); }
  function haveMqtt() { return !!(global.mqtt && typeof global.mqtt.connect === 'function'); }
  function rid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function call(fn) { if (typeof fn === 'function') fn.apply(null, [].slice.call(arguments, 1)); }
  function parse(p) { try { return JSON.parse(typeof p === 'string' ? p : new TextDecoder().decode(p)); } catch (e) { return null; } }
  function opts(tag) {
    return { clientId: 'sm' + tag + '_' + rid(), clean: true, connectTimeout: 8000, reconnectPeriod: 3000, keepalive: 30, protocolVersion: 4 };
  }

  /* ---------------- TV side ---------------- */
  function Host(room, handlers) {
    this.room = room; this.h = handlers || {}; this.dead = false;
    this.route = new Map(); this.clients = []; this.state = [];
    this.mode = (wantLocal() || !haveMqtt()) ? 'local' : 'relay';
    this.start();
  }
  Host.prototype.start = function () {
    var self = this;
    if (this.mode === 'local') {
      this.bc = new BroadcastChannel(PREFIX + this.room);
      this.bc.onmessage = function (e) {
        var m = e.data; if (!m || m.to !== 'host' || !m.from) return;
        call(self.h.onMessage, m.from, m.msg);
      };
      setTimeout(function () { call(self.h.onReady); }, 0);
      return;
    }
    this.base = PREFIX + this.room;
    var readyFired = false;
    BROKERS.forEach(function (url, bi) {
      self.state[bi] = 'connecting';
      var c;
      try { c = global.mqtt.connect(url, opts('tv')); } catch (e) { self.state[bi] = 'down'; return; }
      self.clients[bi] = c;
      c.on('connect', function () {
        c.subscribe(self.base + '/h', { qos: 0 }, function (err) {
          if (err || self.dead) return;
          self.state[bi] = 'ok';
          if (!readyFired) { readyFired = true; call(self.h.onReady); }
          call(self.h.onStatus, self.summary());
        });
      });
      c.on('message', function (topic, payload) {
        if (self.dead) return;
        var m = parse(payload); if (!m || !m.from) return;
        self.route.set(m.from, bi);          // reply on the relay this phone is using
        call(self.h.onMessage, m.from, m.msg);
      });
      var down = function () { if (self.state[bi] !== 'down') { self.state[bi] = 'down'; call(self.h.onStatus, self.summary()); } };
      c.on('offline', down); c.on('error', down);
    });
    setTimeout(function () { if (!readyFired && !self.dead) call(self.h.onError, { type: 'network' }); }, 12000);
  };
  Host.prototype.summary = function () {
    var ok = this.state.filter(function (s) { return s === 'ok'; }).length;
    return { ok: ok, total: BROKERS.length };
  };
  Host.prototype.send = function (id, msg) {
    if (this.dead || !id) return;
    if (this.mode === 'local') { this.bc.postMessage({ to: id, from: 'host', msg: msg }); return; }
    var bi = this.route.get(id), c = this.clients[bi];
    if (c && c.connected) { try { c.publish(this.base + '/c/' + id, JSON.stringify({ from: 'host', msg: msg }), { qos: 0 }); } catch (e) {} }
  };
  Host.prototype.destroy = function () {
    this.dead = true;
    try { if (this.bc) this.bc.close(); } catch (e) {}
    this.clients.forEach(function (c) { try { c && c.end(true); } catch (e) {} });
  };

  /* ---------------- Phone side ---------------- */
  function Client(room, handlers) {
    this.room = room; this.h = handlers || {}; this.dead = false; this.open = false; this.linked = false;
    this.id = rid(); this.base = PREFIX + room;
    this.mode = (wantLocal() || !haveMqtt()) ? 'local' : 'relay';
    var b = Number(qs().get('b')); this.bi = (b >= 0 && b < BROKERS.length) ? b : 0;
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
          self.linked = true; call(self.h.onMessage, m.msg);
        };
      }
      this.open = true; setTimeout(function () { call(self.h.onOpen); }, 0);
      return;
    }
    if (this.c) { var old = this.c; this.c = null; try { old.end(true); } catch (e) {} }
    var c;
    try { c = this.c = global.mqtt.connect(BROKERS[this.bi], opts('ph')); }
    catch (e) { call(self.h.onStatus, 'error', 'relay ' + (this.bi + 1)); return this.next(2000); }
    call(self.h.onStatus, 'relay', 'Connecting to relay ' + (this.bi + 1) + ' of ' + BROKERS.length + '…');
    clearTimeout(this.ct);
    this.ct = setTimeout(function () { if (self.c === c && !c.connected && !self.linked) { call(self.h.onStatus, 'error', 'relay ' + (self.bi + 1) + ' timed out'); self.next(0); } }, 9000);
    c.on('connect', function () {
      if (self.c !== c) return;
      clearTimeout(self.ct);
      c.subscribe(self.base + '/c/' + self.id, { qos: 0 }, function (err) {
        if (err || self.c !== c) return;
        self.open = true;
        if (!self.linked) call(self.h.onStatus, 'relay', 'Connected to relay ' + (self.bi + 1) + ' — looking for the TV…');
        call(self.h.onOpen);
        self.watchHost(c);
      });
    });
    c.on('message', function (topic, payload) {
      if (self.c !== c) return;
      var m = parse(payload); if (!m || m.from !== 'host') return;
      self.linked = true; clearTimeout(self.ht);
      call(self.h.onMessage, m.msg);
    });
    var fails = 0;
    c.on('close', function () {
      // relay refused us before we ever connected: move on quickly
      if (self.c !== c || self.open || self.linked) return;
      if (++fails >= 2) { clearTimeout(self.ct); call(self.h.onStatus, 'error', 'relay ' + (self.bi + 1) + ' unavailable'); self.next(0); }
    });
    c.on('offline', function () {
      if (self.c !== c) return;
      var was = self.open; self.open = false;
      if (was && self.linked) call(self.h.onClose);
    });
  };
  // If the TV doesn't answer on this relay within a few seconds, try the next relay.
  Client.prototype.watchHost = function (c) {
    var self = this; if (this.linked) return;
    clearTimeout(this.ht);
    this.ht = setTimeout(function () {
      if (self.linked || self.dead || self.c !== c) return;
      call(self.h.onStatus, 'noroom');
      self.next(0);
    }, 6000);
  };
  Client.prototype.next = function (delay) {
    var self = this; if (this.dead) return;
    this.bi = (this.bi + 1) % BROKERS.length;
    clearTimeout(this.rt); this.rt = setTimeout(function () { self.connect(); }, delay || 0);
  };
  Client.prototype.ensure = function () {
    if (this.mode === 'local' || this.dead) return;
    if (!this.c || (!this.c.connected && !this.c.reconnecting)) this.connect();
  };
  Client.prototype.send = function (msg) {
    if (this.dead) return;
    if (this.mode === 'local') { this.bc.postMessage({ to: 'host', from: this.id, msg: msg }); return; }
    if (this.c && this.c.connected) { try { this.c.publish(this.base + '/h', JSON.stringify({ from: this.id, msg: msg }), { qos: 0 }); } catch (e) {} }
  };
  Client.prototype.destroy = function () {
    this.dead = true; clearTimeout(this.rt); clearTimeout(this.ct); clearTimeout(this.ht);
    try { if (this.bc) this.bc.close(); } catch (e) {}
    try { if (this.c) this.c.end(true); } catch (e) {}
  };

  global.GameNet = { Host: Host, Client: Client, PREFIX: PREFIX, BROKERS: BROKERS };
})(window);
