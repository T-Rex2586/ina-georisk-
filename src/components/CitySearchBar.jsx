import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, X, MapPin, Mountain, Building, Layers } from 'lucide-react';
import { regionService } from '../services/regionService';
import { useEnvironment } from '../context/EnvironmentContext';

export default function CitySearchBar({ onSelectLocation = () => {} }) {
  const { volcanoes } = useEnvironment();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapperRef = useRef(null);

  const localResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    const { regencies, kecamatan } = regionService.search(q, {
      maxRegencies: 6,
      maxKecamatan: 4
    });

    const matchedRegencies = regencies.map(r => ({
      ...r,
      type: 'city',
      subType: r.type,
      title: r.name,
      subtitle: `Ibukota: ${r.capital} • ${r.province} • ${r.kecamatanCount} Kec`,
      badgeText: r.type === 'kota' ? 'Kota' : 'Kabupaten'
    }));

    const matchedKecamatan = kecamatan.map(k => {
      const fullKab = regionService.getRegencyByCode(k.kabCode);
      return {
        ...(fullKab || {}),
        id: `kec_${k.kecCode}`,
        name: `Kec. ${k.kecName}, ${k.kabName}`,
        districtName: k.kecName,
        parentKabName: k.kabName,
        type: 'district',
        title: `Kecamatan ${k.kecName}`,
        subtitle: `${k.kabName}, ${k.province} • ${k.desaCount} Desa`,
        badgeText: 'Kecamatan',
        lat: k.lat,
        lon: k.lon
      };
    });

    const matchedVolcanoes = volcanoes
      .filter(v => {
        const name = String(v.name || '').toLowerCase();
        const province = String(v.province || '').toLowerCase();
        return name.includes(q) || province.includes(q);
      })
      .slice(0, 3)
      .map(v => ({
        ...v,
        type: 'volcano',
        title: v.name,
        subtitle: `${v.statusText || 'Status gunung'} • ${v.province || 'Indonesia'}`,
        badgeText: 'Gunung'
      }));

    return [...matchedRegencies, ...matchedKecamatan, ...matchedVolcanoes];
  }, [query, volcanoes]);

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelect = (item) => {
    setQuery(item.title);
    setIsOpen(false);
    onSelectLocation(item);
  };

  const handleKeyDown = (e) => {
    if (!isOpen || localResults.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (prev < localResults.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => (prev > 0 ? prev - 1 : localResults.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < localResults.length) {
        handleSelect(localResults[activeIndex]);
      } else if (localResults.length > 0) {
        handleSelect(localResults[0]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div className="aero-search-wrapper" ref={wrapperRef}>
      <div className="aero-search-box">
        <Search size={14} className="search-icon" />
        <input
          type="text"
          className="search-input"
          placeholder="Cari kota/kabupaten, kecamatan, gunung api..."
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
            setActiveIndex(-1);
          }}
          onFocus={() => {
            if (query.trim()) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
        />
        {query && (
          <button
            className="search-clear-btn"
            onClick={() => {
              setQuery('');
              setIsOpen(false);
            }}
            title="Bersihkan pencarian"
          >
            <X size={13} />
          </button>
        )}
      </div>

      {isOpen && localResults.length > 0 && (
        <div className="aero-search-dropdown">
          <div className="search-dropdown-meta">
            <span>Ditemukan {localResults.length} hasil</span>
          </div>
          {localResults.map((item, idx) => (
            <div
              key={`${item.type}_${item.id}_${idx}`}
              className={`search-dropdown-item ${idx === activeIndex ? 'active' : ''}`}
              onClick={() => handleSelect(item)}
            >
              <div className="item-icon-box">
                {item.type === 'volcano' ? (
                  <Mountain size={14} color="#f97316" />
                ) : item.type === 'district' ? (
                  <Layers size={14} color="#a855f7" />
                ) : item.subType === 'kota' ? (
                  <Building size={14} color="#38bdf8" />
                ) : (
                  <MapPin size={14} color="#38bdf8" />
                )}
              </div>
              <div className="item-text-box">
                <span className="item-title">{item.title}</span>
                <span className="item-subtitle">{item.subtitle}</span>
              </div>
              <span className={`item-badge ${item.type}`}>
                {item.badgeText || (item.type === 'volcano' ? 'Gunung' : 'Daerah')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
