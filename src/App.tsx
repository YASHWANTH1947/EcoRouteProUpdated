/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from "react";
import { 
  Trash2, MapPin, RefreshCw, Database, AlertTriangle, 
  CheckCircle2, Navigation, ArrowRight, Truck, Info, 
  BarChart3, Activity, ShieldCheck
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Fix Leaflet marker icons
// @ts-ignore
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
// @ts-ignore
import markerIcon from "leaflet/dist/images/marker-icon.png";
// @ts-ignore
import markerShadow from "leaflet/dist/images/marker-shadow.png";

// @ts-ignore
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

// Custom Icons
const binIcon = new L.Icon({
  iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-red.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const standbyIcon = new L.Icon({
  iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-blue.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

const truckIcon = new L.Icon({
  iconUrl: "https://cdn-icons-png.flaticon.com/512/2554/2554978.png",
  iconSize: [40, 40],
  iconAnchor: [20, 20],
});

const depotIcon = new L.Icon({
  iconUrl: "https://raw.githubusercontent.com/pointhi/leaflet-color-markers/master/img/marker-icon-2x-black.png",
  shadowUrl: "https://cdnjs.cloudflare.com/ajax/libs/leaflet/0.7.7/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41]
});

interface Bin {
  _id: string;
  binID: string;
  lat: number;
  lng: number;
  fillLevel: number;
  status: "standby" | "active";
  lastReportedImage?: string;
  isVerified: boolean;
}

interface RouteResult {
  route: Bin[];
  totalDistance: number;
  depot: { lat: number; lng: number };
  truckLocation: { lat: number; lng: number };
}

function MapUpdater({ bounds }: { bounds: L.LatLngBoundsExpression | null }) {
  const map = useMap();
  useEffect(() => {
    if (bounds) {
      map.fitBounds(bounds, { padding: [50, 50] });
    }
  }, [bounds, map]);
  return null;
}

export default function App() {
  const [bins, setBins] = useState<Bin[]>([]);
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedBin, setSelectedBin] = useState<Bin | null>(null);
  const [viewMode, setViewMode] = useState<"map" | "grid">("grid");
  const [truckPos, setTruckPos] = useState<[number, number] | null>(null);
  const [notifications, setNotifications] = useState<{id: string, msg: string, type: 'surge' | 'info'}[]>([]);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const fetchBins = async () => {
    try {
      const response = await fetch("/api/bins");
      const data: Bin[] = await response.json();
      
      if (data.length === 0) {
        // Auto-seed if empty
        addNotification("Initializing system with sensor data...", "info");
        await seedDatabase();
        return;
      }

      // Check for new surges
      data.forEach(newBin => {
        const oldBin = bins.find(b => b._id === newBin._id);
        if (newBin.status === 'active' && (!oldBin || oldBin.status === 'standby')) {
          addNotification(`Surge detected at ${newBin.binID}`, 'surge');
        }
      });

      setBins(data);
    } catch (error) {
      console.error("Error fetching bins:", error);
    }
  };

  const addNotification = (msg: string, type: 'surge' | 'info') => {
    const id = Math.random().toString(36).substr(2, 9);
    setNotifications(prev => [{id, msg, type}, ...prev].slice(0, 5));
    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 5000);
  };

  const calculateRoute = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/optimized-route");
      const data = await response.json();
      setRouteResult(data);
      setTruckPos([data.depot.lat, data.depot.lng]);
      setViewMode("map");
      addNotification("Route optimized for current surges", "info");
    } catch (error) {
      console.error("Error calculating route:", error);
    } finally {
      setLoading(false);
    }
  };

  // Truck Simulation Logic
  useEffect(() => {
    if (!routeResult || routeResult.route.length === 0) return;

    const points = [
      [routeResult.depot.lat, routeResult.depot.lng],
      ...routeResult.route.map(b => [b.lat, b.lng])
    ];

    let currentPointIdx = 0;
    let progress = 0;
    const speed = 0.05; // Movement speed

    const interval = setInterval(() => {
      if (currentPointIdx >= points.length - 1) {
        clearInterval(interval);
        return;
      }

      const start = points[currentPointIdx];
      const end = points[currentPointIdx + 1];

      progress += speed;

      if (progress >= 1) {
        progress = 0;
        currentPointIdx++;
        setTruckPos([end[0], end[1]] as [number, number]);
      } else {
        const lat = start[0] + (end[0] - start[0]) * progress;
        const lng = start[1] + (end[1] - start[1]) * progress;
        setTruckPos([lat, lng] as [number, number]);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [routeResult]);

  const seedDatabase = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/seed");
      const data = await response.json();
      setMessage(data.message);
      setRouteResult(null);
      setTruckPos(null);
      fetchBins();
      setTimeout(() => setMessage(""), 3000);
    } catch (error) {
      console.error("Error seeding database:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBins();
    const interval = setInterval(fetchBins, 5000);
    return () => clearInterval(interval);
  }, []);

  const polylinePositions = routeResult 
    ? [
        [routeResult.depot.lat, routeResult.depot.lng] as [number, number],
        ...routeResult.route.map(b => [b.lat, b.lng] as [number, number])
      ]
    : [];

  const mapBounds = polylinePositions.length > 0 
    ? L.latLngBounds(polylinePositions) 
    : bins.length > 0 
      ? L.latLngBounds(bins.map(b => [b.lat, b.lng]))
      : null;

  return (
    <div className="flex flex-col h-screen bg-[#F8FAFC] text-[#0F172A] font-sans overflow-hidden">
      {/* Header */}
      <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-8 z-30 shrink-0">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center text-white shadow-sm">
              <Trash2 size={18} />
            </div>
            <h1 className="text-lg font-bold tracking-tight text-emerald-700">EcoRoute Pro</h1>
          </div>
          
          <div className="hidden md:flex items-center gap-6 border-l border-slate-200 pl-6">
            <div className="flex flex-col">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Local Time</span>
              <span className="text-xs font-mono font-bold text-slate-700">{currentTime.toLocaleTimeString()}</span>
            </div>
            <div className="flex flex-col">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Sat-Link</span>
              <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                <Activity size={10} /> Active
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Encryption</span>
              <span className="text-xs font-bold text-slate-700 flex items-center gap-1">
                <ShieldCheck size={10} className="text-emerald-500" /> AES-256
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <a 
            href="/citizen" 
            target="_blank" 
            rel="noopener noreferrer"
            className="px-4 py-2 bg-slate-900 text-white text-[10px] font-bold uppercase tracking-widest rounded-xl hover:bg-slate-800 transition-all flex items-center gap-2"
          >
            <Info size={14} />
            Citizen Portal
          </a>
          <button 
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="p-2 hover:bg-slate-100 rounded-lg text-slate-500 transition-colors"
          >
            <BarChart3 size={20} />
          </button>
          <div className="flex items-center gap-2 px-3 py-1.5 bg-slate-50 rounded-full border border-slate-100">
            <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
            <span className="text-xs font-semibold text-slate-600 uppercase tracking-wider">System Live</span>
          </div>
          <button
            onClick={calculateRoute}
            disabled={loading}
            className="px-4 py-2 bg-[#0F172A] text-white text-xs font-bold rounded-lg hover:bg-slate-800 transition-all flex items-center gap-2 shadow-sm disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            Refresh Route
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden relative">
        {/* Main Map Area */}
        <main className="flex-1 relative bg-slate-100 min-w-0">
          <MapContainer 
            center={[28.7033, 77.1323]} 
            zoom={13} 
            className="w-full h-full"
            zoomControl={false}
          >
            <TileLayer
              url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
            />
            
            <MapUpdater bounds={mapBounds} />

            {/* Depot */}
            <Marker position={[28.7033, 77.1323]} icon={depotIcon}>
              <Popup>
                <div className="p-1">
                  <p className="font-bold text-sm">Central Depot</p>
                  <p className="text-[10px] text-slate-500 uppercase font-bold">Pitampura HQ</p>
                </div>
              </Popup>
            </Marker>

            {/* Bins */}
            {bins.map(bin => (
              <Marker 
                key={bin._id} 
                position={[bin.lat, bin.lng]} 
                icon={bin.status === 'active' ? binIcon : standbyIcon}
                eventHandlers={{
                  click: () => setSelectedBin(bin)
                }}
              >
                <Popup>
                  <div className="min-w-[180px] p-1">
                    <div className="flex justify-between items-center mb-3">
                      <span className="font-bold text-sm text-slate-900">{bin.binID}</span>
                      <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase ${bin.status === 'active' ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-600'}`}>
                        {bin.status}
                      </span>
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between text-[10px] font-bold text-slate-400 uppercase">
                        <span>Fill Level</span>
                        <span className={bin.fillLevel >= 70 ? 'text-red-600' : 'text-slate-900'}>{bin.fillLevel}%</span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-500 ${bin.fillLevel >= 70 ? 'bg-red-500' : 'bg-emerald-500'}`} 
                          style={{ width: `${bin.fillLevel}%` }} 
                        />
                      </div>
                    </div>
                    {bin.isVerified && (
                      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-1.5 text-emerald-600 text-[10px] font-bold uppercase">
                        <ShieldCheck size={12} />
                        Verified Surge
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}

            {/* Route */}
            {polylinePositions.length > 0 && (
              <>
                {/* Glow Layer */}
                <Polyline 
                  positions={polylinePositions} 
                  color="#10B981" 
                  weight={8} 
                  opacity={0.2}
                  lineCap="round"
                />
                {/* Main Path */}
                <Polyline 
                  positions={polylinePositions} 
                  color="#059669" 
                  weight={3} 
                  opacity={0.9}
                  dashArray="8, 12"
                  lineCap="round"
                />
                {truckPos && (
                  <Marker position={truckPos} icon={truckIcon} zIndexOffset={1000} />
                )}
              </>
            )}
          </MapContainer>

          {/* Floating Stats Card (Bottom Left) */}
          <div className="absolute bottom-8 left-8 z-[1000] pointer-events-none">
            <div className="bg-white p-6 rounded-2xl shadow-xl shadow-slate-200/50 border border-slate-100 w-64 pointer-events-auto">
              <div className="space-y-6">
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Total Distance</p>
                  <div className="flex items-baseline gap-1">
                    <p className="text-3xl font-black text-emerald-600 tracking-tighter">
                      {routeResult ? routeResult.totalDistance.toFixed(2) : "0.00"}
                    </p>
                    <p className="text-sm font-bold text-emerald-600/60 uppercase">km</p>
                  </div>
                </div>
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Active Bins</p>
                  <p className="text-3xl font-black text-slate-900 tracking-tighter">
                    {bins.filter(b => b.status === 'active').length}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Fleet Telemetry Overlay (Top Right) */}
          <div className="absolute top-24 right-8 z-[1000] pointer-events-none hidden lg:block">
            <div className="bg-white/90 backdrop-blur-md p-5 rounded-2xl shadow-xl border border-slate-200 w-72 pointer-events-auto">
              <div className="flex items-center justify-between mb-4">
                <h4 className="text-[10px] font-black text-slate-900 uppercase tracking-[0.2em]">Fleet Telemetry</h4>
                <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
              </div>
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Truck Status</span>
                  <span className="text-[10px] font-bold text-emerald-600 uppercase bg-emerald-50 px-2 py-0.5 rounded">In Transit</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Avg Fill Level</span>
                  <span className="text-[10px] font-bold text-slate-900 uppercase">
                    {(bins.reduce((acc, b) => acc + b.fillLevel, 0) / (bins.length || 1)).toFixed(1)}%
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Optimization</span>
                  <span className="text-[10px] font-bold text-slate-900 uppercase">94% Efficiency</span>
                </div>
                <div className="pt-4 border-t border-slate-100">
                  <div className="flex justify-between text-[9px] font-bold text-slate-400 uppercase mb-2">
                    <span>Route Progress</span>
                    <span>{truckPos ? "68%" : "0%"}</span>
                  </div>
                  <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-500" style={{ width: truckPos ? "68%" : "0%" }} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* View Toggle (Top Center) */}
          <div className="absolute top-6 left-1/2 -translate-x-1/2 z-[1000] bg-white/80 backdrop-blur-md p-1 rounded-xl border border-slate-200 shadow-lg flex gap-1">
            <button 
              onClick={() => setViewMode("map")}
              className={`px-6 py-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${viewMode === "map" ? "bg-[#0F172A] text-white shadow-md" : "text-slate-500 hover:bg-slate-100"}`}
            >
              Tactical Map
            </button>
            <button 
              onClick={() => setViewMode("grid")}
              className={`px-6 py-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-all ${viewMode === "grid" ? "bg-[#0F172A] text-white shadow-md" : "text-slate-500 hover:bg-slate-100"}`}
            >
              Sensor Grid
            </button>
          </div>
        </main>

        {/* Right Sidebar - Bin Details */}
        <AnimatePresence>
          {isSidebarOpen && (
            <motion.aside 
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 384, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              className="bg-white border-l border-slate-200 flex flex-col z-20 shadow-sm overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between shrink-0">
                <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">Node Intelligence</h3>
                <div className="flex gap-2">
                  <button onClick={() => fetchBins()} className="text-slate-400 hover:text-emerald-600 transition-colors">
                    <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                  </button>
                  <button onClick={() => setIsSidebarOpen(false)} className="text-slate-400 hover:text-red-500 transition-colors xl:hidden">
                    <ArrowRight size={16} />
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
                {bins.sort((a, b) => b.fillLevel - a.fillLevel).map(bin => (
                  <div 
                    key={bin._id}
                    onClick={() => {
                      setSelectedBin(bin);
                      setViewMode("map");
                    }}
                    className={`p-4 rounded-xl border transition-all cursor-pointer group ${
                      selectedBin?._id === bin._id 
                        ? 'bg-emerald-50 border-emerald-200 ring-2 ring-emerald-100' 
                        : 'bg-white border-slate-100 hover:border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex justify-between items-start mb-3">
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{bin.binID}</p>
                        <h4 className="text-sm font-bold text-slate-900">Pitampura Sector 8</h4>
                      </div>
                      <div className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase ${
                        bin.status === 'active' ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-400'
                      }`}>
                        {bin.status}
                      </div>
                    </div>
                    
                    <div className="space-y-2">
                      <div className="flex justify-between text-[10px] font-bold uppercase">
                        <span className="text-slate-400">Payload</span>
                        <span className={bin.fillLevel >= 70 ? 'text-red-600' : 'text-slate-900'}>{bin.fillLevel}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                        <div 
                          className={`h-full transition-all duration-500 ${bin.fillLevel >= 70 ? 'bg-red-500' : 'bg-emerald-500'}`} 
                          style={{ width: `${bin.fillLevel}%` }} 
                        />
                      </div>
                    </div>
                    
                    {bin.isVerified && (
                      <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2 text-emerald-600 text-[9px] font-bold uppercase">
                        <ShieldCheck size={12} />
                        Verified Surge
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Bottom Action Bar */}
              <div className="p-6 border-t border-slate-100 bg-slate-50/50 shrink-0">
                <button 
                  onClick={seedDatabase}
                  className="w-full py-3 border border-slate-200 rounded-xl text-[10px] font-bold uppercase tracking-widest text-slate-500 hover:bg-white hover:text-slate-900 transition-all flex items-center justify-center gap-2"
                >
                  <Database size={14} />
                  Reset Grid Data
                </button>
              </div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>

      {/* Grid View Overlay */}
      <AnimatePresence>
        {viewMode === "grid" && (
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute inset-0 top-16 bg-[#F8FAFC] z-40 overflow-y-auto p-12 custom-scrollbar"
          >
            <div className="max-w-7xl mx-auto space-y-12">
              <div className="flex justify-between items-end border-b border-slate-200 pb-12">
                <div>
                  <h2 className="text-5xl font-black tracking-tighter text-slate-900">Sensor Intelligence</h2>
                  <div className="text-slate-400 font-bold text-xs uppercase tracking-[0.2em] mt-4 flex items-center gap-2">
                    <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                    Monitoring 30 active nodes in Pitampura Sector
                  </div>
                </div>
                <div className="flex gap-12">
                  <div className="text-right">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Network Health</p>
                    <p className="text-4xl font-black text-emerald-600 tracking-tighter">99.9%</p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">Active Surges</p>
                    <p className="text-4xl font-black text-red-500 tracking-tighter">{bins.filter(b => b.status === 'active').length}</p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {bins.map((bin) => (
                  <motion.div
                    key={bin._id}
                    whileHover={{ y: -4 }}
                    className={`bg-white border rounded-2xl p-6 shadow-sm hover:shadow-xl hover:shadow-slate-200/50 transition-all cursor-pointer group ${
                      bin.status === "active" ? "border-red-200 ring-4 ring-red-50/50" : "border-slate-100"
                    }`}
                    onClick={() => {
                      setSelectedBin(bin);
                      setViewMode("map");
                    }}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400 group-hover:bg-emerald-50 group-hover:text-emerald-600 transition-colors">
                        <Database size={20} />
                      </div>
                      <div className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase ${
                        bin.status === "active" ? "bg-red-100 text-red-600" : "bg-slate-100 text-slate-400"
                      }`}>
                        {bin.status}
                      </div>
                    </div>

                    <div className="space-y-6">
                      <div>
                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{bin.binID}</p>
                        <h3 className="text-sm font-bold text-slate-900 mt-1">Sector 8 Node</h3>
                      </div>
                      
                      <div className="space-y-2">
                        <div className="flex justify-between text-[10px] font-bold uppercase">
                          <span className="text-slate-400">Utilization</span>
                          <span className={bin.fillLevel >= 70 ? "text-red-600" : "text-slate-900"}>{bin.fillLevel}%</span>
                        </div>
                        <div className="w-full h-1.5 bg-slate-50 rounded-full overflow-hidden border border-slate-100">
                          <div 
                            className={`h-full transition-all duration-500 ${bin.fillLevel >= 70 ? 'bg-red-500' : 'bg-emerald-500'}`} 
                            style={{ width: `${bin.fillLevel}%` }} 
                          />
                        </div>
                      </div>

                      {bin.isVerified && (
                        <div className="flex items-center gap-2 text-[9px] text-emerald-600 font-bold uppercase pt-4 border-t border-slate-50">
                          <ShieldCheck size={14} />
                          Citizen Verified
                        </div>
                      )}
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Info Panel (When Bin Selected) */}
      <AnimatePresence>
        {selectedBin && (
          <motion.div 
            initial={{ opacity: 0, x: 400 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 400 }}
            className="absolute top-20 right-8 w-96 bg-white border border-slate-200 rounded-3xl shadow-2xl z-[1001] overflow-hidden flex flex-col max-h-[calc(100vh-120px)]"
          >
            <div className="p-6 bg-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
                <span className="font-bold text-xs uppercase tracking-widest">Node Telemetry</span>
              </div>
              <button 
                onClick={() => setSelectedBin(null)} 
                className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center hover:bg-white/20 transition-colors"
              >
                ×
              </button>
            </div>
            
            <div className="p-8 space-y-8 overflow-y-auto custom-scrollbar">
              <div>
                <h3 className="text-4xl font-black tracking-tighter text-slate-900 uppercase italic leading-none">{selectedBin.binID}</h3>
                <p className="text-slate-400 text-[10px] font-bold uppercase tracking-[0.2em] mt-3">Pitampura Grid Infrastructure</p>
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="p-5 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-2">Payload</p>
                  <p className={`text-3xl font-black tracking-tighter ${selectedBin.fillLevel >= 70 ? 'text-red-600' : 'text-slate-900'}`}>{selectedBin.fillLevel}%</p>
                </div>
                <div className="p-5 bg-slate-50 rounded-2xl border border-slate-100">
                  <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest mb-2">Status</p>
                  <p className={`text-3xl font-black tracking-tighter ${selectedBin.isVerified ? 'text-emerald-600' : 'text-slate-300'}`}>
                    {selectedBin.isVerified ? 'OK' : '---'}
                  </p>
                </div>
              </div>

              {selectedBin.lastReportedImage && (
                <div className="space-y-3">
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Visual Evidence</p>
                  <div className="relative rounded-2xl overflow-hidden border border-slate-100 shadow-inner group">
                    <img src={selectedBin.lastReportedImage} className="w-full h-48 object-cover transition-transform duration-700 group-hover:scale-110" alt="Overflow Proof" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                    <div className="absolute bottom-4 left-4 flex items-center gap-2">
                      <ShieldCheck size={14} className="text-emerald-400" />
                      <span className="text-[10px] font-bold text-white uppercase tracking-wider">AI Validated</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-4">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Utilization History (24h)</p>
                <div className="flex items-end gap-1.5 h-16 px-2">
                  {[45, 52, 48, 60, 75, 82, 90, 85, 70, 65, 55, 40].map((h, i) => (
                    <div 
                      key={i} 
                      className={`flex-1 rounded-t-sm transition-all duration-500 ${h > 70 ? 'bg-red-400' : 'bg-emerald-400'}`} 
                      style={{ height: `${h}%` }}
                    />
                  ))}
                </div>
                <div className="flex justify-between text-[8px] font-bold text-slate-300 uppercase tracking-tighter">
                  <span>00:00</span>
                  <span>06:00</span>
                  <span>12:00</span>
                  <span>18:00</span>
                  <span>24:00</span>
                </div>
              </div>

              <div className="pt-6 border-t border-slate-100 flex gap-3">
                <button className="flex-1 bg-emerald-600 text-white py-4 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-100">
                  Dispatch Unit
                </button>
                <button className="flex-1 border border-slate-200 py-4 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all text-slate-500">
                  History
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <style>{`
        .custom-scrollbar::-webkit-scrollbar { width: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #E2E8F0; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #CBD5E1; }
        
        .leaflet-container { z-index: 1; background: #F8FAFC !important; }
        .leaflet-popup-content-wrapper { border-radius: 16px !important; padding: 4px !important; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.1) !important; border: 1px solid #F1F5F9 !important; }
        .leaflet-popup-tip { background: white !important; border: 1px solid #F1F5F9 !important; }
      `}</style>
    </div>
  );
}
