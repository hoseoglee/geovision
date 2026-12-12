#!/usr/bin/env python3
"""노출된 내 카메라 점검 — 집 네트워크 스캔 (2026-12-12)

GeoVision 의 '내 카메라 노출 점검' 화면이 읽는 결과를 만든다. 집(max 가 있는 네트워크)만 본다.
  1) 집 인터넷 주소(공인 IP) 와, 그 주소를 밖에서 훑은 기록(Shodan InternetDB — 무료·키 없음·조회만)
  2) 공유기의 자동 문 열기(UPnP) 목록 — 카메라가 스스로 포트를 열어 두는 흔한 경로
  3) 집 안(같은 /24)에서 카메라가 쓰는 포트(RTSP 554 등)가 열린 기기
  → 셋을 맞대어 "집 안 카메라가 밖에서 보이는가"를 판정해 JSON 으로 저장.

Insecam 같은 사이트가 남의 카메라를 찾는 방법(인터넷 전체를 훑어 기본 비밀번호 카메라 수집)을
'내 집 주소 하나'에만 되짚어 보는 방어용 점검이다. 다른 주소는 보지 않는다.

실행: max 호스트에서 cron 6시간마다 (컨테이너 안에서는 집 LAN·UPnP 멀티캐스트가 안 보인다).
출력: $GV_STATE_DIR/exposure.json (기본 ~/.anima/state/geovision/exposure.json)
"""
from __future__ import annotations

import concurrent.futures as cf
import ipaddress
import json
import os
import re
import socket
import subprocess
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

STATE = Path(os.environ.get("GV_STATE_DIR", str(Path.home() / ".anima/state/geovision"))) / "exposure.json"
UA = "GeoVision-exposure-check/1.0"

# 카메라·녹화기가 흔히 쓰는 포트 → 쉬운 설명
CAM_PORTS = {
    554: "RTSP 영상 통로", 8554: "RTSP 영상 통로", 10554: "RTSP 영상 통로",
    37777: "다후아(Dahua) 녹화기", 34567: "중국산 저가 카메라(XMeye)", 8000: "하이크비전(Hikvision) 장비",
    8899: "ONVIF 카메라 제어", 1935: "RTMP 방송 통로", 9527: "중국산 카메라 관리",
    81: "카메라 웹 화면(흔한 대체 포트)", 88: "카메라 웹 화면(흔한 대체 포트)",
    8080: "웹 관리 화면", 8081: "웹 관리 화면", 8443: "웹 관리 화면(https)",
    5000: "시놀로지 NAS(감시 카메라 앱)", 5001: "시놀로지 NAS(감시 카메라 앱)",
}
# 집 안 스캔에서 '카메라'로 볼 근거가 되는 포트 (웹 포트만 열린 기기는 카메라로 단정하지 않는다)
STRONG_CAM_PORTS = [554, 8554, 10554, 37777, 34567, 8000, 8899, 9527]
CAM_VENDOR_RE = re.compile(r"hikvision|dahua|axis|foscam|xiongmai|xmeye|reolink|amcrest|uniview|hipcam|vivotek|"
                           r"netwave|tapo|imou|ezviz|wyze|ipcam|ip camera|webcam|dvr|nvr|onvif|ipc", re.I)


def http_get(url: str, timeout: float = 15, data: bytes | None = None, headers: dict | None = None) -> tuple[int, str, dict]:
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read(200_000).decode("utf-8", "ignore"), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read(20_000).decode("utf-8", "ignore"), dict(e.headers or {})


def public_ip() -> str | None:
    for u in ("https://api.ipify.org", "https://ifconfig.me/ip", "https://icanhazip.com"):
        try:
            code, body, _ = http_get(u, 10)
            ip = body.strip()
            if code == 200 and ipaddress.ip_address(ip):
                return ip
        except Exception:
            continue
    return None


def internetdb(ip: str) -> dict:
    """Shodan InternetDB — 인터넷 전체를 훑는 스캐너가 이 주소에서 본 열린 포트·장비 이름"""
    try:
        code, body, _ = http_get(f"https://internetdb.shodan.io/{ip}", 15)
    except Exception as e:
        return {"ok": False, "error": str(e)}
    if code == 404:
        return {"ok": True, "ports": [], "cpes": [], "tags": [], "vulns": [], "hostnames": [], "note": "기록 없음"}
    if code != 200:
        return {"ok": False, "error": f"HTTP {code}"}
    d = json.loads(body)
    return {"ok": True, **{k: d.get(k, []) for k in ("ports", "cpes", "tags", "vulns", "hostnames")}}


def lan_info() -> tuple[str | None, str | None]:
    """기본 경로의 (내 LAN 주소, 공유기 주소)"""
    try:
        out = subprocess.run(["ip", "-4", "route", "show", "default"], capture_output=True, text=True, timeout=5).stdout
        m = re.search(r"default via (\S+) dev \S+.*?src (\S+)", out)
        if m:
            return m.group(2), m.group(1)
    except Exception:
        pass
    return None, None


def upnp_mappings(local_ip: str | None) -> dict:
    """공유기에 UPnP 로 열린 포트 목록. 공유기가 UPnP 를 꺼 두었으면 응답이 없다(그게 안전한 상태)"""
    msg = ("M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\n"
           "ST: urn:schemas-upnp-org:device:InternetGatewayDevice:1\r\n\r\n").encode()
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.settimeout(3)
    try:
        if local_ip:
            s.bind((local_ip, 0))
        s.sendto(msg, ("239.255.255.250", 1900))
        loc = None
        end = time.time() + 4
        while time.time() < end:
            try:
                d, _ = s.recvfrom(4096)
            except socket.timeout:
                break
            m = re.search(r"(?im)^location:\s*(\S+)", d.decode("utf-8", "ignore"))
            if m:
                loc = m.group(1)
                break
    finally:
        s.close()
    if not loc:
        return {"responded": False, "mappings": []}
    try:
        _, desc, _ = http_get(loc, 8)
        base = re.match(r"(https?://[^/]+)", loc).group(1)
        ctrl, stype = None, None
        for svc in ("WANIPConnection", "WANPPPConnection"):
            m = re.search(rf"<serviceType>(urn:schemas-upnp-org:service:{svc}:\d)</serviceType>.*?<controlURL>([^<]+)</controlURL>", desc, re.S)
            if m:
                stype, ctrl = m.group(1), m.group(2)
                break
        if not ctrl:
            return {"responded": True, "mappings": [], "error": "포트 목록 기능 없음"}
        url = ctrl if ctrl.startswith("http") else base + ("" if ctrl.startswith("/") else "/") + ctrl
        maps = []
        for i in range(64):
            body = (f'<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" '
                    f's:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>'
                    f'<u:GetGenericPortMappingEntry xmlns:u="{stype}"><NewPortMappingIndex>{i}</NewPortMappingIndex>'
                    f'</u:GetGenericPortMappingEntry></s:Body></s:Envelope>').encode()
            code, xml, _ = http_get(url, 6, body, {"Content-Type": 'text/xml; charset="utf-8"',
                                                    "SOAPAction": f'"{stype}#GetGenericPortMappingEntry"'})
            if code != 200:
                break
            root = ET.fromstring(xml)
            g = {el.tag.split("}")[-1]: (el.text or "") for el in root.iter()}
            maps.append({"externalPort": int(g.get("NewExternalPort") or 0), "protocol": g.get("NewProtocol"),
                         "internalClient": g.get("NewInternalClient"), "internalPort": int(g.get("NewInternalPort") or 0),
                         "description": g.get("NewPortMappingDescription"), "enabled": g.get("NewEnabled") == "1"})
        return {"responded": True, "mappings": maps}
    except Exception as e:
        return {"responded": True, "mappings": [], "error": str(e)}


def port_open(ip: str, port: int, timeout: float = 0.4) -> bool:
    try:
        with socket.create_connection((ip, port), timeout=timeout):
            return True
    except OSError:
        return False


def http_banner(ip: str, port: int) -> str:
    """기기 웹 화면 제목·Server 머리글 — 제조사 추정용 (로그인은 시도하지 않는다)"""
    try:
        code, body, hdr = http_get(f"http://{ip}:{port}/", 3)
        title = re.search(r"<title[^>]*>([^<]{0,80})", body, re.I)
        return " ".join(x for x in (hdr.get("Server", ""), title.group(1).strip() if title else "") if x)
    except Exception:
        return ""


def scan_lan(local_ip: str, gateway: str | None) -> list[dict]:
    net = ipaddress.ip_network(f"{local_ip}/24", strict=False)
    hosts = [str(h) for h in net.hosts() if str(h) not in (local_ip,)]
    found: dict[str, list[int]] = {}

    def probe(args):
        ip, port = args
        return ip, port, port_open(ip, port)

    jobs = [(h, p) for h in hosts for p in STRONG_CAM_PORTS]
    with cf.ThreadPoolExecutor(128) as ex:
        for ip, port, ok in ex.map(probe, jobs):
            if ok:
                found.setdefault(ip, []).append(port)
    cams = []
    for ip, ports in sorted(found.items(), key=lambda x: ipaddress.ip_address(x[0])):
        web = [p for p in (80, 81, 88, 8080, 443) if port_open(ip, p)]
        banner = next((b for p in web if p != 443 and (b := http_banner(ip, p))), "")
        cams.append({"ip": ip, "ports": sorted(ports + web), "banner": banner[:120],
                     "isGateway": ip == gateway, "likelyCamera": bool(CAM_VENDOR_RE.search(banner)) or any(p in (554, 8554, 37777, 34567, 8899, 9527) for p in ports)})
    return cams


def lan_device_count() -> int:
    """스캔 뒤 응답한 집 안 기기 수(ARP 표) — '기기 N대를 봤다'는 안내용"""
    try:
        out = subprocess.run(["ip", "neigh"], capture_output=True, text=True, timeout=5).stdout
        return len({l.split()[0] for l in out.splitlines() if "lladdr" in l and l.startswith(("192.168.", "10.", "172."))
                    and not l.split()[2].startswith(("br-", "docker", "veth"))})
    except Exception:
        return 0


def main() -> None:
    t0 = time.time()
    local_ip, gateway = lan_info()
    pub = public_ip()
    idb = internetdb(pub) if pub else {"ok": False, "error": "공인 주소 확인 실패"}
    upnp = upnp_mappings(local_ip)
    lan = scan_lan(local_ip, gateway) if local_ip else []

    # 판정: 집 안 카메라로 이어지는 UPnP 문 / 밖에서 보이는 카메라 포트
    cam_ips = {c["ip"] for c in lan if c["likelyCamera"]}
    upnp_to_cam = [m for m in upnp.get("mappings", []) if m.get("internalClient") in cam_ips or m.get("internalPort") in CAM_PORTS]
    for c in lan:
        c["exposedVia"] = [f"{m['externalPort']}/{m['protocol']}" for m in upnp.get("mappings", []) if m.get("internalClient") == c["ip"]]
    out = {
        "scannedAt": int(time.time() * 1000), "tookSec": round(time.time() - t0, 1),
        "home": {"publicIp": pub, "lanIp": local_ip, "gateway": gateway, "internetdb": idb},
        "upnp": upnp, "lan": lan, "lanDevices": lan_device_count(),
        "findings": {"upnpToCamera": upnp_to_cam,
                     "publicCamPorts": [p for p in idb.get("ports", []) if p in CAM_PORTS]},
    }
    STATE.parent.mkdir(parents=True, exist_ok=True)
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(out, ensure_ascii=False, indent=1))
    tmp.replace(STATE)
    print(f"[exposure] 공인 {pub} 열린포트 {idb.get('ports')} · UPnP {'응답' if upnp['responded'] else '없음'} "
          f"{len(upnp.get('mappings', []))}개 · 집안 카메라후보 {len(lan)}대 · {out['tookSec']}초 → {STATE}")


if __name__ == "__main__":
    main()
