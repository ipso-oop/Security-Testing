#!/bin/bash

# Standard-Skript für Kali Linux Sicherheitsanalysen
# Autor: Roman Camenzind
# Version: 1.0

# Überprüfen, ob das Skript mit Root-Rechten ausgeführt wird
if [ "$EUID" -ne 0 ]; then
  echo "Bitte führen Sie dieses Skript mit Root-Rechten aus!"
  exit 1
fi

# Farben für die Ausgabe
GREEN='\033[0;32m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

# Ziel und Verzeichnisse definieren
echo -e "${CYAN}[+] Geben Sie die Ziel-URL oder IP-Adresse ein:${NC}"
read TARGET
OUTPUT_DIR="scan_results_$(date +%Y%m%d_%H%M%S)"
mkdir -p $OUTPUT_DIR

echo -e "${GREEN}[+] Ergebnisse werden in: $OUTPUT_DIR gespeichert.${NC}"

# Schritt 1: Subdomain-Suche mit amass
echo -e "${CYAN}[1/5] Subdomain-Suche mit amass...${NC}"
amass enum -passive -d $TARGET -o $OUTPUT_DIR/subdomains.txt
echo -e "${GREEN}[+] Subdomain-Suche abgeschlossen. Ergebnisse in subdomains.txt${NC}"

# Schritt 2: DNS-Auflösung der gefundenen Subdomains
echo -e "${CYAN}[2/5] DNS-Auflösung der gefundenen Subdomains...${NC}"
while read -r subdomain; do
  host $subdomain >> $OUTPUT_DIR/dns_resolution.txt
done < $OUTPUT_DIR/subdomains.txt
echo -e "${GREEN}[+] DNS-Auflösung abgeschlossen. Ergebnisse in dns_resolution.txt${NC}"

# Schritt 3: Port-Scan mit Nmap
echo -e "${CYAN}[3/5] Port-Scan mit Nmap...${NC}"
nmap -p- -T4 -oN $OUTPUT_DIR/nmap_full_scan.txt $TARGET
nmap -A -T4 -oN $OUTPUT_DIR/nmap_service_scan.txt $TARGET
echo -e "${GREEN}[+] Nmap-Scans abgeschlossen. Ergebnisse in nmap_full_scan.txt und nmap_service_scan.txt${NC}"

# Schritt 4: Schwachstellensuche mit Nikto
echo -e "${CYAN}[4/5] Schwachstellensuche mit Nikto...${NC}"
nikto -h $TARGET -output $OUTPUT_DIR/nikto_scan.txt
echo -e "${GREEN}[+] Nikto-Scan abgeschlossen. Ergebnisse in nikto_scan.txt${NC}"

# Schritt 5: SSL/TLS-Analyse mit testssl.sh
echo -e "${CYAN}[5/5] SSL/TLS-Analyse mit testssl.sh...${NC}"
testssl.sh $TARGET > $OUTPUT_DIR/ssl_analysis.txt
echo -e "${GREEN}[+] SSL/TLS-Analyse abgeschlossen. Ergebnisse in ssl_analysis.txt${NC}"

# Abschließende Informationen
echo -e "${CYAN}[+] Sicherheitsanalyse abgeschlossen.${NC}"
echo -e "${GREEN}[+] Ergebnisse gespeichert in: $OUTPUT_DIR${NC}"
echo -e "${CYAN}[+] Denken Sie daran, die Ergebnisse zu analysieren und Berichte zu erstellen.${NC}"

exit 0
