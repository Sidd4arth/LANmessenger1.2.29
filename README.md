<img width="1131" height="535" alt="image" src="https://github.com/user-attachments/assets/e301aeaf-a501-47d6-8253-13ad464973df" />


<img width="1130" height="532" alt="image" src="https://github.com/user-attachments/assets/0334f9ef-79fe-4514-bff0-98bf563579e6" />


<img width="1130" height="632" alt="image" src="https://github.com/user-attachments/assets/6348657a-3e1a-402f-85ca-87b1899f9f2f" />


<img width="1132" height="636" alt="image" src="https://github.com/user-attachments/assets/2226ab38-6d10-467d-be32-992d6cbcbdbf" />


# LAN Messenger


### Installation

```bash
# Install dependencies
npm install

# Start the application
npm start

# Development mode (with DevTools)
npm run dev
```


## Network Requirements

- All devices must be on the same local network
- UDP ports 41234 and 41235 must be accessible
- No internet connection required

## File Structure

```
lanmessenger1.2.29/
├── main.js              # Electron main process
├── renderer.js          # UI logic
├── index.html           # Application structure
├── styles.css           # Premium dark theme
├── discovery.js         # Peer discovery (UDP)
├── signaling.js         # WebRTC signaling
├── connection-manager.js # WebRTC connections
├── message-handler.js   # Message protocol
├── file-transfer.js     # File sharing
├── storage.js           # LocalStorage wrapper
├── utils.js             # Utility functions
└── package.json         # Dependencies




