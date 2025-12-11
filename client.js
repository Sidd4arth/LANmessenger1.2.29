// Browser client for LAN Messenger
const socket = io();

// Utility functions (browser-compatible)
function formatTime(timestamp) {
    const date = new Date(timestamp);
    return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
}

function sanitizeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function generateId() {
    return Math.random().toString(36).substr(2, 9);
}

// State
let myId = null; // Will be assigned by server
let myUsername = localStorage.getItem('lanmessenger_username') || '';
let currentPeerId = null;
let peers = new Map(); // peerId -> { id, username, ip, connected }
let peerConnections = new Map(); // peerId -> SimplePeer instance
let messages = new Map(); // peerId -> [messages]

// DOM Elements
const usernameInput = document.getElementById('username-input');
const peersList = document.getElementById('peers-list');
const peerCount = document.getElementById('peer-count');
const messagesContainer = document.getElementById('messages-container');
const messageInput = document.getElementById('message-input');
const sendBtn = document.getElementById('send-btn');
const attachBtn = document.getElementById('attach-btn');
const inputArea = document.getElementById('input-area');
const currentPeerName = document.getElementById('current-peer-name');
const connectionStatus = document.getElementById('connection-status');

// Initialize
function init() {
    if (myUsername) {
        usernameInput.value = myUsername;
        socket.emit('set-username', myUsername);
    }

    setupEventListeners();
    setupSocketListeners();
}

// Event Listeners
function setupEventListeners() {
    // Username change
    usernameInput.addEventListener('change', () => {
        myUsername = usernameInput.value.trim() || 'Anonymous';
        localStorage.setItem('lanmessenger_username', myUsername);
        socket.emit('set-username', myUsername);
    });

    // Send message
    sendBtn.addEventListener('click', sendMessage);
    messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    // Auto-resize textarea
    messageInput.addEventListener('input', () => {
        messageInput.style.height = 'auto';
        messageInput.style.height = messageInput.scrollHeight + 'px';
    });
}

// Socket.io listeners
function setupSocketListeners() {
    // Receive our assigned ID from server
    socket.on('your-id', (id) => {
        myId = id;
        console.log('Received ID from server:', myId);
    });

    // Send username immediately on connect
    socket.on('connect', () => {
        if (myUsername) {
            socket.emit('set-username', myUsername);
        }
    });

    // Initial peers list
    socket.on('peers-list', (peersList) => {
        // Filter out peers with username 'Server' (that's our discovery instance)
        peersList.filter(p => p.username !== 'Server').forEach(peer => addPeer(peer));
    });

    // Peer discovery
    socket.on('peer-discovered', (peer) => {
        if (peer.username !== 'Server') {
            addPeer(peer);
        }
    });

    socket.on('peer-left', (peer) => {
        removePeer(peer.id);
    });

    socket.on('peer-timeout', (peer) => {
        removePeer(peer.id);
    });

    // WebRTC signaling
    socket.on('webrtc-signal', (data) => {
        handleSignal(data);
    });
}

// Peer Management
function addPeer(peer) {
    if (myId && peer.id === myId) return; // Don't add ourselves

    peers.set(peer.id, {
        id: peer.id,
        username: peer.username,
        ip: peer.ip,
        connected: false
    });

    renderPeersList();
}

function removePeer(peerId) {
    peers.delete(peerId);

    // Close connection if exists
    const conn = peerConnections.get(peerId);
    if (conn) {
        conn.destroy();
        peerConnections.delete(peerId);
    }

    renderPeersList();

    if (currentPeerId === peerId) {
        currentPeerId = null;
        showWelcomeScreen();
    }
}

function renderPeersList() {
    peerCount.textContent = peers.size;

    if (peers.size === 0) {
        peersList.innerHTML = `
      <div class="empty-state">
        <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="30" stroke="rgba(255,255,255,0.1)" stroke-width="2"/>
          <path d="M32 20v24M20 32h24" stroke="rgba(255,255,255,0.2)" stroke-width="2" stroke-linecap="round"/>
        </svg>
        <p>Searching for peers...</p>
      </div>
    `;
        return;
    }

    const peersArray = Array.from(peers.values());
    peersList.innerHTML = peersArray.map(peer => {
        const initial = peer.username.charAt(0).toUpperCase();
        const isActive = currentPeerId === peer.id;
        const statusText = peer.connected ? 'Connected' : 'Available';
        const statusColor = peer.connected ? 'var(--success)' : 'var(--text-muted)';

        return `
      <div class="peer-item ${isActive ? 'active' : ''}" data-peer-id="${peer.id}">
        <div class="peer-avatar">${initial}</div>
        <div class="peer-info">
          <div class="peer-name">${sanitizeHtml(peer.username)}</div>
          <div class="peer-status">
            <span class="peer-status-dot" style="background: ${statusColor}"></span>
            ${statusText}
          </div>
        </div>
      </div>
    `;
    }).join('');

    // Add click listeners
    document.querySelectorAll('.peer-item').forEach(item => {
        item.addEventListener('click', () => {
            const peerId = item.dataset.peerId;
            selectPeer(peerId);
        });
    });
}

function selectPeer(peerId) {
    const peer = peers.get(peerId);
    if (!peer) return;

    currentPeerId = peerId;

    // Update UI
    renderPeersList();
    currentPeerName.textContent = peer.username;
    inputArea.style.display = 'flex';

    // Connect if not connected
    if (!peer.connected) {
        connectToPeer(peerId, true);
        updateConnectionStatus('Connecting...');
    } else {
        updateConnectionStatus('Connected');
    }

    // Load messages
    renderMessages(peerId);
}

function updateConnectionStatus(status) {
    connectionStatus.textContent = status;
}

// WebRTC Connection
function connectToPeer(peerId, initiator) {
    if (peerConnections.has(peerId)) return;

    const peer = new SimplePeer({
        initiator: initiator,
        trickle: true,
        config: {
            iceServers: [] // LAN only
        }
    });

    peerConnections.set(peerId, peer);

    peer.on('signal', (signal) => {
        socket.emit('webrtc-signal', {
            from: myId,
            to: peerId,
            signal: signal
        });
    });

    peer.on('connect', () => {
        console.log('Connected to peer:', peerId);
        const peerInfo = peers.get(peerId);
        if (peerInfo) {
            peerInfo.connected = true;
            renderPeersList();
            if (currentPeerId === peerId) {
                updateConnectionStatus('Connected');
            }
        }
    });

    peer.on('data', (data) => {
        handlePeerData(peerId, data);
    });

    peer.on('error', (err) => {
        console.error('Peer connection error:', err);
    });

    peer.on('close', () => {
        console.log('Peer connection closed:', peerId);
        peerConnections.delete(peerId);
        const peerInfo = peers.get(peerId);
        if (peerInfo) {
            peerInfo.connected = false;
            renderPeersList();
            if (currentPeerId === peerId) {
                updateConnectionStatus('Disconnected');
            }
        }
    });
}

function handleSignal(data) {
    if (!myId || data.to !== myId) {
        console.log('Ignoring signal - myId:', myId, 'data.to:', data.to);
        return;
    }

    console.log('Received signal from:', data.from, 'to:', data.to);

    const peerId = data.from;
    let peer = peerConnections.get(peerId);

    if (!peer) {
        // Incoming connection
        connectToPeer(peerId, false);
        peer = peerConnections.get(peerId);
    }

    if (peer) {
        peer.signal(data.signal);
    }
}

function handlePeerData(peerId, data) {
    try {
        const message = JSON.parse(data.toString());
        if (message.type === 'text') {
            addMessage(peerId, {
                type: 'text',
                text: message.text,
                timestamp: message.timestamp,
                sender: message.username,
                received: true
            });
        }
    } catch (err) {
        console.error('Error parsing peer data:', err);
    }
}

// Message Management
function sendMessage() {
    const text = messageInput.value.trim();
    if (!text || !currentPeerId) return;

    const peer = peerConnections.get(currentPeerId);
    if (!peer) {
        alert('Not connected to peer');
        return;
    }

    const message = {
        type: 'text',
        text: text,
        timestamp: Date.now(),
        username: myUsername || 'Anonymous'
    };

    // Send to peer
    peer.send(JSON.stringify(message));

    // Add to local messages
    addMessage(currentPeerId, {
        type: 'text',
        text: text,
        timestamp: message.timestamp,
        sender: myUsername || 'You',
        received: false
    });

    // Clear input
    messageInput.value = '';
    messageInput.style.height = 'auto';
}

function addMessage(peerId, message) {
    if (!messages.has(peerId)) {
        messages.set(peerId, []);
    }

    messages.get(peerId).push(message);

    // Render if this is the current peer
    if (peerId === currentPeerId) {
        renderMessages(peerId);
    }
}

function renderMessages(peerId) {
    const peerMessages = messages.get(peerId) || [];

    if (peerMessages.length === 0) {
        messagesContainer.innerHTML = `
      <div class="welcome-screen">
        <div class="welcome-content">
          <h2>Start chatting!</h2>
          <p>Send a message to begin the conversation</p>
        </div>
      </div>
    `;
        return;
    }

    const peer = peers.get(peerId);
    const peerInitial = peer ? peer.username.charAt(0).toUpperCase() : '?';
    const myInitial = (myUsername || 'A').charAt(0).toUpperCase();

    messagesContainer.innerHTML = peerMessages.map(msg => {
        const isReceived = msg.received;
        const initial = isReceived ? peerInitial : myInitial;
        const sender = isReceived ? msg.sender : 'You';

        return `
        <div class="message ${isReceived ? 'received' : 'sent'}">
          <div class="message-avatar">${initial}</div>
          <div class="message-content">
            <div class="message-header">
              <span class="message-sender">${sanitizeHtml(sender)}</span>
              <span class="message-time">${formatTime(msg.timestamp)}</span>
            </div>
            <div class="message-bubble">
              <div class="message-text">${sanitizeHtml(msg.text)}</div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Scroll to bottom
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function showWelcomeScreen() {
    currentPeerName.textContent = 'Select a peer to start chatting';
    connectionStatus.textContent = '';
    inputArea.style.display = 'none';

    messagesContainer.innerHTML = `
    <div class="welcome-screen">
      <div class="welcome-content">
        <svg width="120" height="120" viewBox="0 0 120 120" fill="none">
          <circle cx="60" cy="60" r="55" stroke="url(#welcomeGradient)" stroke-width="3" opacity="0.3"/>
          <circle cx="60" cy="60" r="40" stroke="url(#welcomeGradient)" stroke-width="3" opacity="0.5"/>
          <circle cx="60" cy="60" r="25" fill="url(#welcomeGradient)" opacity="0.7"/>
          <defs>
            <linearGradient id="welcomeGradient" x1="0" y1="0" x2="120" y2="120">
              <stop offset="0%" stop-color="#667eea"/>
              <stop offset="100%" stop-color="#764ba2"/>
            </linearGradient>
          </defs>
        </svg>
        <h2>Welcome to LAN Messenger</h2>
        <p>Select a peer from the sidebar to start chatting</p>
        <div class="features">
          <div class="feature">
            <span class="feature-icon">💬</span>
            <span>Instant messaging</span>
          </div>
          <div class="feature">
            <span class="feature-icon">🔒</span>
            <span>Serverless & secure</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

// Initialize app
init();
