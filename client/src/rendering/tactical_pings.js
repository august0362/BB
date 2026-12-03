import {visualPosition} from '../gameplay/combat_state.js';
import {MAP_PING_TYPES, minimapBounds, minimapWorldPoint} from '../gameplay/tactical_ping.js';

export class TacticalPings {
  constructor(host, view) {
    this.host = host;
    this.view = view;
    this.world = host.querySelector('.map-ping-world');
    this.mini = host.querySelector('.map-ping-mini');
    this.markers = host.querySelector('.map-ping-markers');
    this.choices = host.querySelector('.map-ping-choices');
    this.toggle = host.querySelector('.map-ping-toggle');
    this.target = host.querySelector('.map-ping-target');
    this.pan = host.querySelector('.minimap-pan');
    this.followButton = host.querySelector('.minimap-follow');
    this.nodes = new Map();
    this.buttons = Object.entries(MAP_PING_TYPES).map(([kind, type]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.style.color = type.color;
      button.textContent = `${type.icon} ${type.label}`;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        this.kind = Number(kind);
        for (const choice of this.buttons) choice.setAttribute('aria-pressed', String(choice === button));
        this.target.hidden = false;
        this.target.focus({preventScroll: true});
      });
      this.choices.append(button);
      return button;
    });
    this.toggle.addEventListener('click', () => {
      if (this.open) return this.close(true);
      this.view.input.releaseAll('map-ping');
      this.choices.hidden = false;
      this.toggle.setAttribute('aria-expanded', 'true');
      this.buttons[0].focus({preventScroll: true});
    });
    this.target.addEventListener('click', event => this.send(event));
    this.mini.addEventListener('pointermove', event => {
      event.stopPropagation();
      this.view.input.clearPointerAim();
    });
    this.pan.addEventListener('pointerdown', event => {
      if (event.button !== 0 || this.panPointer != null) return;
      event.preventDefault();
      event.stopPropagation();
      this.panPointer = event.pointerId;
      this.pan.setPointerCapture(event.pointerId);
      this.view.input.clearPointerAim();
      this.panTo(event.clientX, event.clientY);
    });
    this.pan.addEventListener('pointermove', event => {
      if (this.panPointer === event.pointerId) this.panTo(event.clientX, event.clientY);
    });
    this.pan.addEventListener('lostpointercapture', () => { this.panPointer = null; });
    this.pan.addEventListener('click', event => {
      if (event.detail !== 0) return;
      const rect = this.pan.getBoundingClientRect();
      this.panTo(rect.left + rect.width / 2, rect.top + rect.height / 2);
      this.view.input.activate();
    });
    this.followButton.addEventListener('click', () => {
      this.followTank();
      this.view.input.activate();
    });
    host.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !this.open) return;
      event.preventDefault();
      event.stopPropagation();
      this.close(true);
    });
    host.addEventListener('focusout', event => {
      if (this.open && !host.contains(event.relatedTarget)) this.close();
    });
  }

  get open() { return !this.choices.hidden; }

  panTo(clientX, clientY) {
    const geometry = this.view.geometry, rect = this.pan.getBoundingClientRect();
    if (!geometry || !rect.width || !rect.height || this.pan.hidden) return;
    if (this.open) this.close(true);
    this.cameraTarget = minimapWorldPoint(rect, geometry, clientX, clientY);
  }

  followTank() {
    this.cameraTarget = null;
    if (this.panPointer != null && this.pan.hasPointerCapture(this.panPointer))
      this.pan.releasePointerCapture(this.panPointer);
    this.panPointer = null;
  }

  close(restoreInput = false) {
    this.kind = null;
    this.choices.hidden = true;
    this.target.hidden = true;
    this.toggle.setAttribute('aria-expanded', 'false');
    for (const button of this.buttons) button.setAttribute('aria-pressed', 'false');
    if (restoreInput && !this.view.input.activate()) this.toggle.focus({preventScroll: true});
  }

  send(event) {
    const {client, geometry} = this.view;
    const state = client.combat;
    if (!this.kind || !geometry || !state || !client.canControl()) return;
    const self = state.actors[state.selfObjectId];
    if (!self) return;
    const rect = this.target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const position = event.detail === 0 ? visualPosition(self, performance.now())
      : minimapWorldPoint(rect, geometry, event.clientX, event.clientY);
    const now = performance.now();
    if (now >= this.nextSendAt && client.sendMapPing(this.kind, Math.round(position.x), Math.round(position.y))) {
      this.nextSendAt = now + 1000;
    }
    this.close(true);
  }

  clear() {
    this.host.hidden = true;
    this.close();
    this.followTank();
    this.nodes.clear();
    this.markers.replaceChildren();
    this.world.replaceChildren();
    this.state = null;
    this.nextSendAt = 0;
  }

  render(state, now, blocked) {
    if (state !== this.state) {
      this.clear();
      this.state = state;
    }
    if (state.result) {
      if (!this.host.hidden) this.clear();
      return;
    }
    const {width, height, roboActive, geometry, client} = this.view;
    if (this.host.hidden) this.host.hidden = false;
    const canPing = !blocked && this.view.prepared.catalog.mapPings && client.canControl();
    this.pan.hidden = blocked;
    this.followButton.hidden = blocked || !this.cameraTarget;
    this.toggle.hidden = !canPing;
    this.toggle.disabled = now < this.nextSendAt;
    if (!canPing && this.open) this.close();
    const {left, top, size} = minimapBounds(width, height, roboActive);
    const layout = `${left}:${top}:${size}`;
    if (this.layout !== layout) {
      Object.assign(this.mini.style, {left: `${left}px`, top: `${top}px`, width: `${size}px`, height: `${size}px`});
      this.mini.classList.toggle('is-native', roboActive);
      this.layout = layout;
    }
    for (const ping of state.mapPings) {
      if (now >= ping.expiresAt) continue;
      const type = MAP_PING_TYPES[ping.kind];
      let nodes = this.nodes.get(ping.id);
      if (!nodes) {
        const world = this.marker(type, 'map-ping-world-marker');
        const mini = this.marker(type, 'map-ping-mini-marker');
        mini.style.left = `${100 * ping.x / geometry.width}%`;
        mini.style.top = `${100 * ping.y / geometry.height}%`;
        this.world.append(world);
        this.markers.append(mini);
        nodes = {world, mini, expiresAt: ping.expiresAt};
        this.nodes.set(ping.id, nodes);
      }
      const {x, y} = this.view.screenPoint(ping.x, ping.y);
      nodes.world.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    }
    for (const [id, {world, mini, expiresAt}] of this.nodes) {
      if (now < expiresAt) continue;
      world.remove();
      mini.remove();
      this.nodes.delete(id);
    }
  }

  marker(type, className) {
    const node = document.createElement('div');
    const marker = document.createElement('span');
    node.className = className;
    node.style.setProperty('--ping-color', type.color);
    marker.className = 'map-ping-icon';
    marker.textContent = type.icon;
    node.append(marker);
    if (className === 'map-ping-world-marker') {
      const label = document.createElement('span');
      label.className = 'map-ping-label';
      label.textContent = type.label;
      node.append(label);
    }
    return node;
  }
}
