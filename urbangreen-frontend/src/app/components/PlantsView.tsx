import { useState, useEffect } from 'react';
import { Plus, Pencil, Trash2, Sprout, BookOpen, Camera, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from './ui/dialog';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { PlantJournalPanel } from './PlantJournalPanel';
import {
  getPlants, createPlant, updatePlant, deletePlant, getZones, getPlantSpecies, getZoneReadings,
  uploadPlantPhoto, deletePlantPhoto,
  Plant, Zone, PlantSpecies, ZoneReading,
} from '../../lib/api';

const statusColors: Record<string, string> = {
  healthy: 'text-[#22C55E] bg-[#22C55E]/10',
  attention: 'text-[#F59E0B] bg-[#F59E0B]/10',
  critical: 'text-[#EF4444] bg-[#EF4444]/10',
};

const CUSTOM = 'custom';
const MAX_PHOTO_MB = 3;

// photo_url comes from the API; read it loosely so the build works even before the Plant type is updated
const photoOf = (plant: Plant | null): string | null => (plant as any)?.photo_url ?? null;

type MetricKey = 'temperature' | 'humidity' | 'soil_moisture' | 'ph';

type Metric = {
  key: MetricKey;
  label: string;
  unit: string;
  minKey: keyof PlantSpecies;
  maxKey: keyof PlantSpecies;
};

type Range = { lo: number | null; hi: number | null };

const metrics: Metric[] = [
  { key: 'temperature', label: 'Temperature', unit: '\u00B0C', minKey: 'temp_min', maxKey: 'temp_max' },
  { key: 'humidity', label: 'Humidity', unit: '%', minKey: 'humidity_min', maxKey: 'humidity_max' },
  { key: 'soil_moisture', label: 'Soil moisture', unit: '%', minKey: 'soil_moisture_min', maxKey: 'soil_moisture_max' },
  { key: 'ph', label: 'pH', unit: '', minKey: 'ph_min', maxKey: 'ph_max' },
];

function rangeFor(species: PlantSpecies, m: Metric): Range | null {
  const lo = species[m.minKey] as number | null;
  const hi = species[m.maxKey] as number | null;
  if (lo === null && hi === null) return null;
  return { lo, hi };
}

function statusFor(value: number, range: Range): 'low' | 'ok' | 'high' {
  if (range.lo !== null && value < range.lo) return 'low';
  if (range.hi !== null && value > range.hi) return 'high';
  return 'ok';
}

function rangeText(range: Range, unit: string) {
  if (range.lo !== null && range.hi !== null) return `${range.lo}\u2013${range.hi}${unit}`;
  if (range.lo !== null) return `${range.lo}${unit}+`;
  return `up to ${range.hi}${unit}`;
}

function StatusBadge({ status }: { status: 'low' | 'ok' | 'high' }) {
  if (status === 'ok') {
    return <span className="shrink-0 px-2 py-0.5 rounded-full text-xs text-[#22C55E] bg-[#22C55E]/10">In range</span>;
  }
  if (status === 'low') {
    return <span className="shrink-0 px-2 py-0.5 rounded-full text-xs text-[#38BDF8] bg-[#38BDF8]/10">Too low</span>;
  }
  return <span className="shrink-0 px-2 py-0.5 rounded-full text-xs text-[#EF4444] bg-[#EF4444]/10">Too high</span>;
}

interface PlantsViewProps {
  currentUser?: { id?: number; role: string } | null;
}

export function PlantsView({ currentUser }: PlantsViewProps) {
  const [plants, setPlants] = useState<Plant[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [speciesList, setSpeciesList] = useState<PlantSpecies[]>([]);
  const [readings, setReadings] = useState<ZoneReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingPlant, setEditingPlant] = useState<Plant | null>(null);
  const [journalPlant, setJournalPlant] = useState<Plant | null>(null);
  const [name, setName] = useState('');
  const [species, setSpecies] = useState('');
  const [speciesChoice, setSpeciesChoice] = useState<string>(CUSTOM);
  const [zoneId, setZoneId] = useState<string>('');
  const [status, setStatus] = useState('healthy');
  const [saving, setSaving] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);

  const loadData = async () => {
    try {
      const [plantsRes, zonesRes] = await Promise.all([getPlants(), getZones()]);
      setPlants(plantsRes.data);
      setZones(zonesRes.data);
    } catch (err) {
      console.error('Failed to load plants', err);
      toast.error('Failed to load plants');
    } finally {
      setLoading(false);
    }

    try {
      const speciesRes = await getPlantSpecies();
      setSpeciesList(speciesRes.data);
    } catch (err) {
      console.error('Failed to load plant library', err);
    }

    try {
      // All zones, last 30 days, newest first
      const readingsRes = await getZoneReadings(undefined, 30);
      setReadings(readingsRes.data);
    } catch (err) {
      console.error('Failed to load readings', err);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const findSpecies = (value: string | null | undefined) => {
    if (!value) return undefined;
    return speciesList.find((s) => s.name.toLowerCase() === value.trim().toLowerCase());
  };

  // Newest reading in this zone that actually has a value for the metric
  const latestValue = (zoneIdValue: number, key: MetricKey): number | null => {
    const found = readings.find((r) => r.zone_id === zoneIdValue && r[key] !== null);
    return found ? (found[key] as number) : null;
  };

  const hasZoneReadings = (zoneIdValue: number) => readings.some((r) => r.zone_id === zoneIdValue);

  const openAddDialog = () => {
    setEditingPlant(null);
    setName('');
    setSpecies('');
    setSpeciesChoice(CUSTOM);
    setZoneId(zones[0] ? String(zones[0].id) : '');
    setStatus('healthy');
    setPhotoFile(null);
    setPhotoPreview(null);
    setRemovePhoto(false);
    setDialogOpen(true);
  };

  const openEditDialog = (plant: Plant) => {
    setEditingPlant(plant);
    setName(plant.name);
    setSpecies(plant.species || '');
    const match = findSpecies(plant.species);
    setSpeciesChoice(match ? String(match.id) : CUSTOM);
    setZoneId(String(plant.zone_id));
    setStatus(plant.status);
    setPhotoFile(null);
    setPhotoPreview(photoOf(plant));
    setRemovePhoto(false);
    setDialogOpen(true);
  };

  const handlePhotoPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file');
      return;
    }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      toast.error(`Photo must be ${MAX_PHOTO_MB}MB or smaller`);
      return;
    }
    setPhotoFile(file);
    setPhotoPreview(URL.createObjectURL(file));
    setRemovePhoto(false);
  };

  const handlePhotoClear = () => {
    setPhotoFile(null);
    setPhotoPreview(null);
    setRemovePhoto(true);
  };

  const handleSpeciesChoice = (value: string) => {
    setSpeciesChoice(value);
    if (value !== CUSTOM) {
      const chosen = speciesList.find((s) => String(s.id) === value);
      if (chosen) setSpecies(chosen.name);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.error('Plant name is required');
      return;
    }
    if (!zoneId) {
      toast.error('Please select a zone');
      return;
    }
    setSaving(true);
    try {
      let saved: Plant;
      if (editingPlant) {
        const res = await updatePlant(editingPlant.id, { name, species, zone_id: Number(zoneId), status });
        saved = res.data;
      } else {
        const res = await createPlant({ name, species, zone_id: Number(zoneId), status });
        saved = res.data;
      }

      // Photo is a separate request so the existing create/update calls stay untouched
      try {
        if (photoFile) {
          const photoRes = await uploadPlantPhoto(saved.id, photoFile);
          saved = photoRes.data;
        } else if (removePhoto && editingPlant && photoOf(editingPlant)) {
          const photoRes = await deletePlantPhoto(saved.id);
          saved = photoRes.data;
        }
      } catch (err) {
        console.error('Failed to save plant photo', err);
        toast.error('Plant saved, but the photo could not be uploaded');
      }

      if (editingPlant) {
        setPlants((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        toast.success('Plant updated');
      } else {
        setPlants((prev) => [...prev, saved]);
        toast.success('Plant created');
      }
      setDialogOpen(false);
    } catch (err: any) {
      const message = err.response?.data?.message || 'Failed to save plant';
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (plant: Plant) => {
    if (!confirm(`Delete "${plant.name}"?`)) return;
    try {
      await deletePlant(plant.id);
      setPlants(plants.filter((p) => p.id !== plant.id));
      toast.success('Plant deleted');
    } catch (err) {
      console.error('Failed to delete plant', err);
      toast.error('Failed to delete plant');
    }
  };

  const idealLine = (plant: Plant) => {
    const match = findSpecies(plant.species);
    if (!match) return null;
    const parts: string[] = [];
    if (match.temp_min !== null && match.temp_max !== null) {
      parts.push(`${match.temp_min}\u2013${match.temp_max}\u00B0C`);
    }
    if (match.water_every_days) {
      parts.push(`water every ${match.water_every_days}d`);
    }
    return parts.length > 0 ? `Ideal: ${parts.join(' \u00B7 ')}` : null;
  };

  // Conditions block: latest zone readings vs this plant's library ranges
  const renderConditions = (plant: Plant) => {
    const match = findSpecies(plant.species);

    if (!match) {
      return (
        <p className="text-muted-foreground text-xs pt-3 mt-3 border-t border-border">
          No ideal range set. Pick a species from the Plant Library (Edit) to see if conditions are too low or too high.
        </p>
      );
    }

    if (!hasZoneReadings(plant.zone_id)) {
      return (
        <p className="text-muted-foreground text-xs pt-3 mt-3 border-t border-border">
          No readings logged for this zone in the last 30 days.
        </p>
      );
    }

    const rows = metrics
      .map((m) => {
        const range = rangeFor(match, m);
        const value = latestValue(plant.zone_id, m.key);
        if (!range || value === null) return null;
        return { m, range, value, st: statusFor(value, range) };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);

    if (rows.length === 0) {
      return (
        <p className="text-muted-foreground text-xs pt-3 mt-3 border-t border-border">
          No matching readings or ideal ranges to compare yet.
        </p>
      );
    }

    return (
      <div className="space-y-2 pt-3 mt-3 border-t border-border">
        <p className="text-muted-foreground text-xs">Current conditions in this zone</p>
        {rows.map(({ m, range, value, st }) => (
          <div key={m.key} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-muted-foreground min-w-0">
              <span className="text-foreground">{m.label} {value}{m.unit}</span>
              {' '}(ideal {rangeText(range, m.unit)})
            </span>
            <StatusBadge status={st} />
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-foreground mb-1 sm:mb-2">Plants</h2>
          <p className="text-muted-foreground text-sm sm:text-base">Manage your plants across all zones</p>
        </div>
        <button
          onClick={openAddDialog}
          disabled={zones.length === 0}
          className="flex items-center justify-center gap-2 px-4 py-2.5 sm:py-2 bg-[#22C55E] text-white rounded-lg hover:bg-[#16A34A] transition-colors disabled:opacity-50 w-full sm:w-auto"
        >
          <Plus className="w-4 h-4" />
          Add Plant
        </button>
      </div>

      {zones.length === 0 && !loading && (
        <div className="p-4 bg-[#F59E0B]/10 border border-[#F59E0B]/20 rounded-lg text-[#F59E0B] text-sm">
          You need to create a Zone first before adding plants.
        </div>
      )}

      {loading ? (
        <p className="text-muted-foreground">Loading plants...</p>
      ) : plants.length === 0 ? (
        <div className="bg-card rounded-2xl p-12 border border-border text-center">
          <Sprout className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No plants yet. Add your first plant to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {plants.map((plant) => (
            <div key={plant.id} className="bg-card rounded-2xl p-5 sm:p-6 border border-border">
              <div className="flex items-start justify-between mb-3">
                {photoOf(plant) ? (
                  <img
                    src={photoOf(plant) as string}
                    alt={plant.name}
                    className="w-14 h-14 rounded-xl object-cover border border-border"
                  />
                ) : (
                  <div className="w-14 h-14 bg-[#22C55E]/20 rounded-xl flex items-center justify-center">
                    <Sprout className="w-6 h-6 text-[#22C55E]" />
                  </div>
                )}
                <div className="flex gap-2">
                  <button onClick={() => openEditDialog(plant)} aria-label="Edit plant" className="p-2 hover:bg-muted rounded-lg transition-colors">
                    <Pencil className="w-4 h-4 text-muted-foreground" />
                  </button>
                  <button onClick={() => handleDelete(plant)} aria-label="Delete plant" className="p-2 hover:bg-muted rounded-lg transition-colors">
                    <Trash2 className="w-4 h-4 text-[#EF4444]" />
                  </button>
                </div>
              </div>
              <h3 className="text-foreground mb-1 break-words">{plant.name}</h3>
              <p className="text-muted-foreground text-sm mb-1">
                {plant.species || 'Unknown species'} {'\u00B7'} {plant.zone?.name || '\u2014'}
              </p>
              {idealLine(plant) && (
                <p className="text-muted-foreground text-xs mb-1">{idealLine(plant)}</p>
              )}

              {renderConditions(plant)}

              <div className="flex items-center justify-between mt-4">
                <span className={`inline-block px-3 py-1 rounded-full text-xs ${statusColors[plant.status] || ''}`}>
                  {plant.status}
                </span>
                <button
                  onClick={() => setJournalPlant(plant)}
                  className="flex items-center gap-2 px-3 py-1 text-sm bg-muted text-foreground rounded-lg hover:bg-muted/70 transition-colors"
                >
                  <BookOpen className="w-4 h-4" />
                  Journal
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <PlantJournalPanel
        plant={journalPlant}
        open={journalPlant !== null}
        onClose={() => setJournalPlant(null)}
        currentUser={currentUser}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-card border-border text-foreground">
          <DialogHeader>
            <DialogTitle className="text-foreground">{editingPlant ? 'Edit Plant' : 'Add Plant'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 max-h-[70vh] overflow-y-auto pr-1">
            <div>
              <Label className="text-muted-foreground mb-2 block">Photo (optional)</Label>
              <div className="flex items-center gap-4">
                {photoPreview ? (
                  <img src={photoPreview} alt="Plant preview" className="w-20 h-20 rounded-xl object-cover border border-border" />
                ) : (
                  <div className="w-20 h-20 rounded-xl bg-[#22C55E]/10 border border-dashed border-border flex items-center justify-center">
                    <Sprout className="w-7 h-7 text-[#22C55E]" />
                  </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 px-3 py-2 text-sm bg-muted text-foreground rounded-lg hover:bg-muted/70 transition-colors cursor-pointer">
                    <Camera className="w-4 h-4" />
                    {photoPreview ? 'Change photo' : 'Add photo'}
                    <input type="file" accept="image/*" onChange={handlePhotoPick} className="hidden" />
                  </label>
                  {photoPreview && (
                    <button
                      type="button"
                      onClick={handlePhotoClear}
                      className="flex items-center gap-2 px-3 py-2 text-sm text-[#EF4444] hover:bg-muted rounded-lg transition-colors"
                    >
                      <X className="w-4 h-4" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <p className="text-muted-foreground text-xs mt-2">JPG or PNG, up to {MAX_PHOTO_MB}MB.</p>
            </div>
            <div>
              <Label htmlFor="plant-name" className="text-muted-foreground mb-2 block">Plant Name</Label>
              <Input
                id="plant-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Tomato Plant A"
                className="bg-background border-border text-foreground"
              />
            </div>
            <div>
              <Label className="text-muted-foreground mb-2 block">Species</Label>
              <Select value={speciesChoice} onValueChange={handleSpeciesChoice}>
                <SelectTrigger className="bg-background border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {speciesList.map((s) => (
                    <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                  ))}
                  <SelectItem value={CUSTOM}>Other (type manually)</SelectItem>
                </SelectContent>
              </Select>
              {speciesChoice === CUSTOM && (
                <Input
                  id="plant-species"
                  value={species}
                  onChange={(e) => setSpecies(e.target.value)}
                  placeholder="e.g. Solanum lycopersicum"
                  className="bg-background border-border text-foreground mt-2"
                />
              )}
            </div>
            <div>
              <Label className="text-muted-foreground mb-2 block">Zone</Label>
              <Select value={zoneId} onValueChange={setZoneId}>
                <SelectTrigger className="bg-background border-border text-foreground">
                  <SelectValue placeholder="Select a zone" />
                </SelectTrigger>
                <SelectContent>
                  {zones.map((zone) => (
                    <SelectItem key={zone.id} value={String(zone.id)}>{zone.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-muted-foreground mb-2 block">Status</Label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="bg-background border-border text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="healthy">Healthy</SelectItem>
                  <SelectItem value="attention">Needs Attention</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <button
              onClick={() => setDialogOpen(false)}
              className="px-4 py-2 bg-muted text-foreground rounded-lg hover:bg-muted/70 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 bg-[#22C55E] text-white rounded-lg hover:bg-[#16A34A] transition-colors disabled:opacity-50"
            >
              {saving ? 'Saving...' : editingPlant ? 'Save Changes' : 'Create Plant'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}