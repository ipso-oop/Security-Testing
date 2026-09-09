const net = require("net");
const { timingSafeEqual } = require("crypto");
const { readFileSync } = require("fs");
const { inspect } = require("util");
const { utils: { parseKey }, Server } = require("ssh2");

// Am Anfang der Datei hinzufügen:
process.on('uncaughtException', (err) => {
  console.error('🚨 Uncaught Exception:', err);
});

// Am Anfang der Datei nach den requires:
console.log('🔄 Script started');

// Konfiguration
const CONFIG = {
  sshPort: 22,  // SSH-Port über 1024
  knockPorts: [37000, 38000, 39000],  // Port-Knocking-Sequenz über 1024
  allowedIPs: new Set(), // Speichert IPs, die SSH nutzen dürfen
  allowedUser: Buffer.from("user"), // Benutzername
  allowedPassword: Buffer.from("password123"), // Passwort
  allowedPubKey: parseKey(readFileSync("ssh_host_rsa_key.pub")), // Public Key
  hostKey: readFileSync("ssh_host_rsa_key"), // Host-Schlüssel
};

// **Helferfunktion für Timing-sichere Vergleiche**
function checkValue(input, allowed) {
  const autoReject = input.length !== allowed.length;
  if (autoReject) {
    allowed = input;
  }
  const isMatch = timingSafeEqual(input, allowed);
  return !autoReject && isMatch;
}

// **Port-Knocking-Server**
let knockSequence = {};

// Funktion zum Zurücksetzen der Sequenz nach Timeout
function resetKnockSequence(clientIP) {
  if (knockSequence[clientIP]) {
    console.log(`⏱️ Timeout für ${clientIP} - Sequenz zurückgesetzt`);
    delete knockSequence[clientIP];
  }
}

// Funktion zum Überprüfen der Knock-Sequenz
function handleKnock(clientIP, port) {
  console.log(`🔍 handleKnock aufgerufen für IP ${clientIP} auf Port ${port}`);
  
  // Initialisieren der Knock-Sequenz für die IP
  if (!knockSequence[clientIP]) {
    console.log(`📝 Neue Knock-Sequenz für ${clientIP} initialisiert`);
    knockSequence[clientIP] = {
      sequence: [],
      lastKnock: Date.now(),
      timeout: setTimeout(() => resetKnockSequence(clientIP), 30000)
    };
  }

  const state = knockSequence[clientIP];
  const currentTime = Date.now();
  
  // Wenn der letzte Knock zu lange her ist, Sequenz zurücksetzen
  if (currentTime - state.lastKnock > 5000) { // 5 Sekunden Timeout zwischen Knocks
    console.log(`⏱️ Zu lange zwischen Knocks - Sequenz zurückgesetzt`);
    state.sequence = [];
  }
  
  state.lastKnock = currentTime;

  // Wenn der aktuelle Port der nächste erwartete Port ist
  if (port === CONFIG.knockPorts[state.sequence.length]) {
    state.sequence.push(port);
    console.log(`✅ Richtiger Port in Sequenz: [${state.sequence.join(', ')}]`);
  } 
  // Wenn der Port der erste in der erwarteten Sequenz ist, starte neue Sequenz
  else if (port === CONFIG.knockPorts[0]) {
    console.log(`🔄 Neustart der Sequenz mit Port ${port}`);
    state.sequence = [port];
  }
  // Wenn der Port nicht passt, ignorieren
  else {
    console.log(`⏭️ Port ${port} ignoriert - passt nicht in Sequenz`);
    return;
  }

  // Prüfen ob die Sequenz vollständig ist
  if (state.sequence.length === CONFIG.knockPorts.length) {
    console.log(`🚀 Port Knocking erfolgreich! SSH für ${clientIP} wird freigeschaltet.`);
    clearTimeout(state.timeout);
    delete knockSequence[clientIP];
    
    CONFIG.allowedIPs.add(clientIP);
    console.log(`📋 Erlaubte IPs: ${[...CONFIG.allowedIPs].join(', ')}`);
    
    setTimeout(() => {
      CONFIG.allowedIPs.delete(clientIP);
      console.log(`🔒 Zugang für ${clientIP} wurde gesperrt.`);
    }, 120000);
  }
}

// Vor dem Port-Knocking Server Setup:
console.log('📌 Setting up port knock servers...');

// Modifizieren Sie den Server-Setup-Code:
CONFIG.knockPorts.forEach((port) => {
  try {
    console.log(`🔧 Attempting to create server for port ${port}`);
    
    const server = new net.Server();
    
    // Debug: Log all events
    server.on('listening', () => {
      console.log(`🎯 Server LISTENING on port ${port}`);
    });
    
    server.on('connection', (socket) => {
      console.log(`\n🔌 NEW CONNECTION on port ${port}`);
      console.log(`Remote Address: ${socket.remoteAddress}`);
      console.log(`Remote Port: ${socket.remotePort}`);
      
      // IP-Adresse extrahieren
      try {
        const clientIP = socket.remoteAddress?.includes(':') 
          ? socket.remoteAddress.split(':').pop() 
          : socket.remoteAddress;
        
        console.log(`Extracted IP: ${clientIP}`);
        
        if (!clientIP) {
          console.log('❌ No valid IP address found');
          socket.end();
          return;
        }

        handleKnock(clientIP, port);
      } catch (err) {
        console.error(`🚨 Error processing connection on port ${port}:`, err);
      } finally {
        socket.end();
      }
    });
    
    // Wichtig: Error handler hinzufügen
    server.on('error', (err) => {
      console.error(`🚨 SERVER ERROR on port ${port}:`, err);
    });

    // Server starten
    console.log(`🚀 Attempting to start server on port ${port}`);
    server.listen(port, '0.0.0.0');
    
  } catch (err) {
    console.error(`💥 CRITICAL ERROR setting up server on port ${port}:`, err);
  }
});

// Test mit einem einzelnen Port
setTimeout(() => {
  const testPort = CONFIG.knockPorts[0]; // Test nur den ersten Port
  console.log(`\n🔍 Testing connection to port ${testPort}...`);
  
  const testClient = new net.Socket();
  
  testClient.on('error', (err) => {
    console.log(`❌ Test client error: ${err.message}`);
  });
  
  testClient.connect(testPort, '127.0.0.1', () => {
    console.log(`✅ Test client connected to port ${testPort}`);
    testClient.end();
  });
}, 2000);

// **SSH-Server**
const sshServer = new Server(
  {
    hostKeys: [CONFIG.hostKey],
  },
  (client) => {
    // Socket-Verbindung aus der Client-Session holen
    const socket = client.socket;
    if (!socket) {
      console.log('❌ Ungültige Verbindung - kein Socket gefunden');
      client.end();
      return;
    }

    const clientIP = socket.remoteAddress;
    if (!clientIP) {
      console.log('❌ Keine gültige IP-Adresse gefunden');
      client.end();
      return;
    }

    // IPv6 zu IPv4 konvertieren falls nötig
    const normalizedIP = clientIP.includes(':') 
      ? clientIP.split(':').pop() 
      : clientIP;

    console.log(`Verbindungsversuch von IP: ${normalizedIP}`);
    console.log(`Erlaubte IPs:`, [...CONFIG.allowedIPs]);

    if (!CONFIG.allowedIPs.has(normalizedIP)) {
      console.log(`❌ Verbindung von ${normalizedIP} verweigert! Kein gültiger Knock.`);
      client.end();
      return;
    }

    console.log(`✅ SSH-Verbindung von ${normalizedIP} akzeptiert.`);

    client
      .on("authentication", (ctx) => {
        if (!checkValue(Buffer.from(ctx.username), CONFIG.allowedUser)) {
          return ctx.reject();
        }

        switch (ctx.method) {
          case "password":
            if (!checkValue(Buffer.from(ctx.password), CONFIG.allowedPassword)) {
              return ctx.reject();
            }
            break;
          case "publickey":
            if (
              ctx.key.algo !== CONFIG.allowedPubKey.type ||
              !checkValue(ctx.key.data, CONFIG.allowedPubKey.getPublicSSH()) ||
              (ctx.signature &&
                CONFIG.allowedPubKey.verify(ctx.blob, ctx.signature, ctx.hashAlgo) !== true)
            ) {
              return ctx.reject();
            }
            break;
          default:
            return ctx.reject();
        }

        ctx.accept();
      })
      .on("ready", () => {
        console.log(`🔑 Client ${normalizedIP} erfolgreich eingeloggt.`);
        client.on("session", (accept, reject) => {
          const session = accept();
          session.once("exec", (accept, reject, info) => {
            console.log(`📌 Befehl empfangen: ${inspect(info.command)}`);
            const stream = accept();
            stream.stderr.write("Oh no, the dreaded errors!\n");
            stream.write("Just kidding about the errors!\n");
            stream.exit(0);
            stream.end();
          });
        });
      })
      .on("close", () => {
        console.log(`🔒 Verbindung zu ${normalizedIP} geschlossen.`);
      });
  }
);

sshServer.listen(CONFIG.sshPort, "0.0.0.0", () => {
  console.log(`🖥️ SSH-Server läuft auf Port ${CONFIG.sshPort}`);
});
