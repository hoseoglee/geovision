// 메뉴용 단색 선 아이콘 (hermes 디자인 원칙: 컬러 이모지 대신 한 스타일의 outline 아이콘, 글자색 상속)
import {
  Satellite, Plane, Ship, Activity, Newspaper, CloudRain, Building2, Car, Cctv, SunMoon,
  Moon, Thermometer, Cable, Shield, Radiation, Anchor, Waves, Sun, Eye, CarFront, Wind,
  Tornado, Mountain, Flame, Fuel, Factory, Droplets, Swords, Radar, Circle,
  TriangleAlert, WifiOff, LocateOff, TrendingUp, Siren, Crosshair,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  satellites: Satellite, satellite: Satellite, flights: Plane, adsb: Plane, ships: Ship,
  earthquakes: Activity, osint: Newspaper, clouds: CloudRain, terrain3d: Building2,
  traffic: Car, cctv: Cctv, terminator: SunMoon, nightLights: Moon, seaTemp: Thermometer,
  cables: Cable, military: Shield, nuclear: Radiation, ports: Anchor, currents: Waves,
  sunPos: Sun, godMode: Eye, vehicles: CarFront, weather: Wind, typhoon: Tornado,
  volcano: Mountain, wildfire: Flame, pipelines: Fuel, refineries: Factory,
  desalination: Droplets, conflicts: Swords, sensorCoverage: Radar,
  gdacs: TriangleAlert, outages: WifiOff, gpsjam: LocateOff, newsSpikes: TrendingUp,
  mil: Crosshair, emergency: Siren,
};

export function MenuIcon({ id, size = 14 }: { id: string; size?: number }) {
  const I = ICONS[id] ?? Circle;
  return <I size={size} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />;
}
