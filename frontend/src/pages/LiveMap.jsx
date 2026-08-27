import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAuth } from '../context/AuthContext';
import { ProtectedRoute } from '../components/ProtectedRoute';
import { io } from 'socket.io-client';

// Fix default icon path issue for leaflet in many bundlers
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: require('leaflet/dist/images/marker-icon-2x.png'),
  iconUrl: require('leaflet/dist/images/marker-icon.png'),
  shadowUrl: require('leaflet/dist/images/marker-shadow.png')
});

const haversineDistanceKm = (lat1, lon1, lat2, lon2) => {
  const toRad = (x) => (x * Math.PI) / 180;
  const R = 6371; // km
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
};

const LiveMap = () => {
  const { user, getAuthHeaders } = useAuth();
  const [shifts, setShifts] = useState({});
  const [center, setCenter] = useState([20.5937, 78.9629]); // fallback center (India)

  useEffect(() => {
    const fetchLive = async () => {
      try {
        const resp = await axios.get(`${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/supervisor/live-patrols`, {
          headers: await getAuthHeaders()
        });

        const map = {};
        (resp.data || []).forEach(s => {
          if (s.currentLatitude && s.currentLongitude) {
            map[s.id] = s;
          }
        });

        setShifts(map);

        // center map on first shift if available
        const first = Object.values(map)[0];
        if (first) setCenter([first.currentLatitude, first.currentLongitude]);
      } catch (err) {
        console.error('Failed to fetch live patrols', err);
      }
    };

    fetchLive();

    const socket = io(import.meta.env.VITE_API_URL || 'http://localhost:5000');

    socket.on('connect', () => {
      console.log('Socket connected', socket.id);
    });

    socket.on('location_update', (data) => {
      setShifts(prev => ({ ...prev, [data.id]: data }));
    });

    socket.on('shift_started', (data) => {
      setShifts(prev => ({ ...prev, [data.id]: data }));
    });

    socket.on('shift_ended', (data) => {
      setShifts(prev => {
        const copy = { ...prev };
        delete copy[data.id];
        return copy;
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [getAuthHeaders]);

  const renderMarkers = () => {
    return Object.values(shifts).map(s => {
      const lat = s.currentLatitude;
      const lng = s.currentLongitude;
      const siteLat = s.site?.latitude;
      const siteLng = s.site?.longitude;
      let eta = 'N/A';

      if (lat && lng && siteLat && siteLng) {
        const distKm = haversineDistanceKm(lat, lng, siteLat, siteLng);
        const avgSpeedKmh = 10; // average speed assumption (walk/bike)
        const hours = distKm / avgSpeedKmh;
        const minutes = Math.round(hours * 60);
        eta = `${minutes} min`;
      }

      return (
        <Marker key={s.id} position={[lat, lng]}>
          <Popup>
            <div>
              <strong>{s.guard?.name || 'Guard'}</strong>
              <div>Shift: {s.id}</div>
              <div>Site: {s.site?.name || 'Unknown'}</div>
              <div>ETA to site: {eta}</div>
              <div>Last update: {s.lastLocationAt ? new Date(s.lastLocationAt).toLocaleTimeString() : 'N/A'}</div>
            </div>
          </Popup>
        </Marker>
      );
    });
  };

  return (
    <div className="w-full h-full" style={{ height: '100vh' }}>
      <MapContainer center={center} zoom={13} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {renderMarkers()}
      </MapContainer>
    </div>
  );
};

export default LiveMap;
