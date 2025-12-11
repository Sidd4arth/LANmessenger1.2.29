// LAN Messenger Server
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const Discovery = require('./discovery');
const { generateId } = require('./utils');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3000;
let discovery;
let myId = generateId();
let connectedClients = new Map(); // socketId -> { id, username }

// Serve static files
app.use(express.static(__dirname));

// Serve index.html
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// Initialize discovery
discovery = new Discovery();
discovery.start(myId, 'Server');

// Discovery events - broadcast to all connected clients
discovery.on('peer-discovered', (peer) => {
    console.log('Peer discovered:', peer);
    io.emit('peer-discovered', peer);
});

discovery.on('peer-left', (peer) => {
    console.log('Peer left:', peer);
    io.emit('peer-left', peer);
});

discovery.on('peer-timeout', (peer) => {
    console.log('Peer timeout:', peer);
    io.emit('peer-timeout', peer);
});

// Socket.io connection handling
io.on('connection', (socket) => {
    console.log('Client connected:', socket.id);

    const clientId = generateId();
    connectedClients.set(socket.id, { id: clientId, username: 'Anonymous' });

    // Send the assigned ID to the client first
    socket.emit('your-id', clientId);

    // Send current peer list (discovery peers + other browser clients)
    const allPeers = [
        ...discovery.getPeers(),
        ...Array.from(connectedClients.values())
            .filter(c => c.id !== clientId)
            .map(c => ({ id: c.id, username: c.username, ip: 'browser' }))
    ];
    socket.emit('peers-list', allPeers);

    // Handle username setting
    socket.on('set-username', (username) => {
        const clientInfo = connectedClients.get(socket.id);
        if (clientInfo) {
            clientInfo.username = username;
            console.log(`Client ${socket.id} set username: ${username}`);

            // Broadcast this client as a new peer to all other clients
            socket.broadcast.emit('peer-discovered', {
                id: clientInfo.id,
                username: username,
                ip: 'browser'
            });
        }
    });

    // Handle WebRTC signaling
    socket.on('webrtc-signal', (data) => {
        // Broadcast signaling data to all other clients
        socket.broadcast.emit('webrtc-signal', data);
    });

    // Handle disconnect
    socket.on('disconnect', () => {
        console.log('Client disconnected:', socket.id);
        const clientInfo = connectedClients.get(socket.id);
        if (clientInfo) {
            // Notify all clients that this peer left
            socket.broadcast.emit('peer-left', { id: clientInfo.id });
        }
        connectedClients.delete(socket.id);
    });
});

// Start server
server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n🚀 LAN Messenger Server running!`);
    console.log(`📡 Local: http://localhost:${PORT}`);
    console.log(`📡 Network: http://192.168.1.6:${PORT}`);
    console.log(`🔍 Discovery running on UDP port 41234\n`);
});

// Cleanup on exit
process.on('SIGINT', () => {
    console.log('\nShutting down...');
    if (discovery) discovery.stop();
    process.exit(0);
});
