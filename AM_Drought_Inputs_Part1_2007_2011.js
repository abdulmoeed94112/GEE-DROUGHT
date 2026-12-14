// =====================================================================
// A.M DROUGHT ANALYZER - PLUGIN INPUT EXPORTER (Pakistan, 2007-2011)  [PART 1 of 4]
// Developers: Abdul Moeed and Emaan Saeed
// =====================================================================
// Har saal (2007-2025) ke liye, har index ka wo data export hota hai
// jo plugin ke tab mein REQUIRED hai. Har index + har saal ka alag Drive
// folder banta hai:   PakDrought_<INDEX>_<YEAR>   (e.g. PakDrought_SPI_2007)
//
// NOTE: GEE Drive export nested sub-folders nahi bana sakta. Isliye folder
// names ek hi prefix (PakDrought_) se shuru hote hain. Export ke baad Drive
// mein "PakDrought_" search karo, sab select karo aur apne bade folder
// (jaise "Pakistan_Drought_Inputs") mein move kar do.
//
// ---------------------------------------------------------------------
// KIS INDEX KE LIYE KONSA DATA  (plugin tab -> file box)
// ---------------------------------------------------------------------
// SPI  (5566 m)    precip_monthly_mm   : CHIRPS Daily, monthly sum      -> "Monthly precipitation"
// PDSI (4638.3 m)  precip_monthly_mm   : TerraClimate 'pr'               -> "Monthly precipitation"
//                  temp_monthly_C      : TerraClimate (tmmn+tmmx)/2      -> "Monthly mean air temperature"
//                  (TerraClimate GEE mein sirf 2024 tak; uske baad CHIRPS + ERA5-Land monthly temp)
// SMI  (11132 m)   soil_moisture_monthly: ERA5-Land Monthly layer-1 SM   -> "Soil moisture"
// KBDI (4000 m)    tmax_daily_C        : ERA5-Land Daily max temp (C)    -> "DAILY maximum air temperature"
//                  precip_daily_mm     : CHIRPS Daily precipitation      -> "DAILY precipitation"
// DSI  (500 m)     et_monthly          : MOD16A2GF ET  (monthly mean)    -> "Evapotranspiration - ET"
//                  pet_monthly         : MOD16A2GF PET (monthly mean)    -> "Potential evapotranspiration - PET"
//                  ndvi_monthly        : MOD13A1 NDVI (monthly max)      -> "NDVI"
// NDDI (1000 m)    red_monthly / nir_monthly / swir_monthly : MOD09A1 b01/b02/b06 (monthly mean, cloud-masked)
//                                                              -> Option A: "Red", "Near-infrared", "Short-wave infrared"
// VCI  (1000 m)    ndvi_monthly        : MOD13A2 NDVI (monthly max)      -> "NDVI series"
// TCI  (1000 m)    lst_monthly_K       : MOD11A2 LST_Day_1km (monthly mean) -> "Land surface temperature (LST) series"
// VHI  (1000 m)    ndvi_monthly + lst_monthly_K (VCI/TCI wali hi files, folder mein dobara) -> "NDVI series" + "LST series"
//
// Har file = ek multi-band GeoTIFF (1 band = 1 time step, oldest first).
// Plugin mein "Add" se poori file ek hi baar add karo (monthly = 12 bands, daily = 365/366 bands).
//
// PLUGIN SETTINGS (har saal ke run ke liye):
//   SPI : Calendar month of FIRST raster = January ; accumulation = 3 months (ya jo chaho)
//   PDSI: Calendar month of FIRST raster = January
//   DSI / VCI / TCI / VHI : Observations per year = 12
//   KBDI: Temperature unit = deg C ; KBDI on first day = 0
//   Resolution = us index ka default (upar likha hai), CRS = EPSG:4326
//
// CAVEAT: sirf 1 saal ka data dene se SPI/PDSI/VCI/TCI/VHI/SMI/DSI "us saal ke andar relative"
// hote hain (plugin warning dega "short record"). Yeh bilkul wohi approach hai jo tumhare
// purane GEE code mein thi (ek saal ka min/max / mean / std).
// =====================================================================

// ===========================
// 0. SETTINGS (yahan change karo)
// ===========================
var pakistan = ee.FeatureCollection('projects/tough-forest-459112-a4/assets/PAK_adm3'); // tumhara boundary (same as before)
var region = pakistan.geometry().bounds();   // export rectangle; Pakistan ke bahar ka area clip se mask hota hai

var START_YEAR = 2007;
var END_YEAR   = 2011;
// Tasks bohat zyada hain (har saal 16 files). Batch mein chalana ho to yahan sirf kuch saal likho:
// var YEARS = [2007, 2008];
var YEARS = [];
for (var y = START_YEAR; y <= END_YEAR; y++) { YEARS.push(y); }

// Sirf wahi indices export honge jo is list mein hon:
var RUN_INDICES = ['SPI', 'PDSI', 'SMI', 'KBDI', 'DSI', 'NDDI', 'VCI', 'TCI', 'VHI'];

var FOLDER_PREFIX = 'PakDrought';       // Drive folder = PakDrought_<INDEX>_<YEAR>
var TERRACLIMATE_LAST_YEAR = 2024;      // GEE catalog mein TerraClimate jahan tak hai. 2025 aa jaye to 2025 kar do.
var KBDI_SPINUP_DAYS = 0;               // KBDI har saal 0 se shuru hota hai (saturated). Chaho to pichle saal ke itne din pehle se
                                        // data export karo (e.g. 120); phir plugin output mein sirf asal saal ke din dekho.

// Resolutions (meters) = plugin defaults = tumhare purane code ke comments
var RES = {SPI: 5566, PDSI: 4638.3, SMI: 11132, KBDI: 4000, DSI: 500, NDDI: 1000, VCI: 1000, TCI: 1000, VHI: 1000};

var NODATA = -9999;  // plugin is value ko NoData maanta hai

// ===========================
// 1. DATASETS
// ===========================
var chirpsDaily = ee.ImageCollection('UCSB-CHG/CHIRPS/DAILY').select('precipitation');        // 5566 m
var terra       = ee.ImageCollection('IDAHO_EPSCOR/TERRACLIMATE');                              // 4638.3 m
var era5Month   = ee.ImageCollection('ECMWF/ERA5_LAND/MONTHLY_AGGR');                           // 11132 m
var era5Daily   = ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR').select('temperature_2m_max'); // 11132 m
var mod16       = ee.ImageCollection('MODIS/061/MOD16A2GF');                                    // 500 m
var mod13a1     = ee.ImageCollection('MODIS/061/MOD13A1');                                      // 500 m  (DSI NDVI)
var mod13a2     = ee.ImageCollection('MODIS/061/MOD13A2');                                      // 1000 m (VCI/VHI NDVI)
var mod11a2     = ee.ImageCollection('MODIS/061/MOD11A2');                                      // 1000 m (LST)
var mod09a1     = ee.ImageCollection('MODIS/061/MOD09A1');                                      // 500 m  (NDDI bands)

// ===========================
// 2. DATA AVAILABILITY CHECK (har source ka har saal ka image count, ek hi baar)
// ===========================
function yearCounts(col) {
  return ee.List(YEARS).map(function (yr) {
    yr = ee.Number(yr);
    return col.filterDate(ee.Date.fromYMD(yr, 1, 1), ee.Date.fromYMD(yr.add(1), 1, 1)).size();
  }).getInfo();
}
var COUNT = {
  chirps: yearCounts(chirpsDaily),
  terra:  yearCounts(terra),
  era5m:  yearCounts(era5Month),
  era5d:  yearCounts(era5Daily),
  mod16:  yearCounts(mod16),
  mod13a1: yearCounts(mod13a1),
  mod13a2: yearCounts(mod13a2),
  mod11:  yearCounts(mod11a2),
  mod09:  yearCounts(mod09a1)
};

// ===========================
// 3. HELPERS
// ===========================
var taskCount = 0;
var skipped = [];

function pad2(n) { return (n < 10 ? '0' : '') + n; }

// 12 monthly composites -> ek 12-band image (band names: <prefix>_<YEAR>_<MM>)
// reducerFn: collection -> single-band image
function monthlyStack(col, reducerFn, year, prefix) {
  var imgs = [], names = [];
  for (var m = 1; m <= 12; m++) {
    var s = ee.Date.fromYMD(year, m, 1);
    imgs.push(reducerFn(col.filterDate(s, s.advance(1, 'month'))).toFloat());
    names.push(prefix + '_' + year + '_' + pad2(m));
  }
  return ee.ImageCollection.fromImages(imgs).toBands().rename(names);
}

// Daily stack (oldest first). band names: <prefix>_YYYYMMDD
function dailyStack(col, year, spin, prefix, mapFn) {
  var t0 = Date.UTC(year, 0, 1) - spin * 86400000;
  var n = (Date.UTC(year + 1, 0, 1) - t0) / 86400000;
  var names = [];
  for (var i = 0; i < n; i++) {
    names.push(prefix + '_' + new Date(t0 + i * 86400000).toISOString().slice(0, 10).replace(/-/g, ''));
  }
  var start = ee.Date(t0);
  var end = ee.Date.fromYMD(year + 1, 1, 1);
  var c = col.filterDate(start, end).sort('system:time_start').map(mapFn);
  return {image: c.toBands().rename(names), n: n};
}

function exportStack(image, index, year, name) {
  var folder = FOLDER_PREFIX + '_' + index + '_' + year;
  var file = index + '_' + name + '_' + year;
  Export.image.toDrive({
    image: image.clip(pakistan).toFloat().unmask(NODATA),
    description: file,
    folder: folder,
    fileNamePrefix: file,
    region: region,
    scale: RES[index],
    crs: 'EPSG:4326',
    maxPixels: 1e13,
    fileFormat: 'GeoTIFF'
  });
  taskCount++;
}

function want(index) { return RUN_INDICES.indexOf(index) !== -1; }
function enough(index, year, ok, why) {
  if (!ok) { skipped.push(index + ' ' + year + ' (' + why + ')'); }
  return ok;
}

// ===========================
// 4. MAIN LOOP: har saal, har index
// ===========================
YEARS.forEach(function (year, i) {
  var isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  var days = isLeap ? 366 : 365;

  // ---- SPI: monthly precipitation (mm), CHIRPS ----
  if (want('SPI') && enough('SPI', year, COUNT.chirps[i] >= days, 'CHIRPS')) {
    var spiP = monthlyStack(chirpsDaily, function (c) { return c.sum(); }, year, 'P');
    exportStack(spiP, 'SPI', year, 'precip_monthly_mm');
  }

  // ---- PDSI: monthly precipitation + monthly mean temperature ----
  if (want('PDSI')) {
    if (year <= TERRACLIMATE_LAST_YEAR) {
      if (enough('PDSI', year, COUNT.terra[i] >= 12, 'TerraClimate')) {
        var pdP = monthlyStack(terra, function (c) { return c.select('pr').mean(); }, year, 'P');
        var pdT = monthlyStack(terra, function (c) {
          // tmmn/tmmx scale 0.1 -> deg C ; mean temperature = (tmmn + tmmx) / 2
          return c.select('tmmn').mean().add(c.select('tmmx').mean()).multiply(0.05);
        }, year, 'T');
        exportStack(pdP, 'PDSI', year, 'precip_monthly_mm');
        exportStack(pdT, 'PDSI', year, 'temp_monthly_C');
      }
    } else if (enough('PDSI', year, COUNT.chirps[i] >= days && COUNT.era5m[i] >= 12, 'CHIRPS/ERA5')) {
      // TerraClimate is saal ke liye nahi: CHIRPS precip + ERA5-Land temperature (same 4638.3 m grid par)
      var pdP2 = monthlyStack(chirpsDaily, function (c) { return c.sum(); }, year, 'P');
      var pdT2 = monthlyStack(era5Month, function (c) {
        return c.select('temperature_2m').mean().subtract(273.15);
      }, year, 'T');
      exportStack(pdP2, 'PDSI', year, 'precip_monthly_mm');
      exportStack(pdT2, 'PDSI', year, 'temp_monthly_C');
    }
  }

  // ---- SMI: monthly soil moisture (m3/m3), ERA5-Land layer 1 ----
  if (want('SMI') && enough('SMI', year, COUNT.era5m[i] >= 12, 'ERA5-Land monthly')) {
    var sm = monthlyStack(era5Month, function (c) { return c.select('volumetric_soil_water_layer_1').mean(); }, year, 'SM');
    exportStack(sm, 'SMI', year, 'soil_moisture_monthly');
  }

  // ---- KBDI: DAILY max temperature (deg C) + DAILY precipitation (mm) ----
  if (want('KBDI') && enough('KBDI', year, COUNT.era5d[i] >= days && COUNT.chirps[i] >= days, 'ERA5 daily/CHIRPS')) {
    var kT = dailyStack(era5Daily, year, KBDI_SPINUP_DAYS, 'TMAX', function (img) {
      return img.subtract(273.15).toFloat().copyProperties(img, ['system:time_start']);
    });
    var kP = dailyStack(chirpsDaily, year, KBDI_SPINUP_DAYS, 'PRCP', function (img) {
      return img.toFloat().copyProperties(img, ['system:time_start']);
    });
    exportStack(kT.image, 'KBDI', year, 'tmax_daily_C');
    exportStack(kP.image, 'KBDI', year, 'precip_daily_mm');
  }

  // ---- DSI: ET, PET, NDVI (500 m, monthly) ----
  if (want('DSI') && enough('DSI', year, COUNT.mod16[i] >= 44 && COUNT.mod13a1[i] >= 22, 'MOD16A2GF/MOD13A1')) {
    // MOD16 scale 0.1 (mm / 8 day); fill values (>32700) mask. Monthly MEAN rakha hai taake
    // 3 ya 4 composites wale mahine barabar rahen (DSI sirf ET/PET ratio use karta hai).
    var etMask = function (band) {
      return function (c) {
        return c.map(function (im) {
          var b = im.select(band);
          return b.updateMask(b.lte(32700)).multiply(0.1);
        }).mean();
      };
    };
    exportStack(monthlyStack(mod16, etMask('ET'), year, 'ET'), 'DSI', year, 'et_monthly');
    exportStack(monthlyStack(mod16, etMask('PET'), year, 'PET'), 'DSI', year, 'pet_monthly');
    exportStack(monthlyStack(mod13a1, function (c) { return c.select('NDVI').max().multiply(0.0001); }, year, 'NDVI'),
      'DSI', year, 'ndvi_monthly');
  }

  // ---- NDDI: Red, NIR, SWIR (Option A), MOD09A1 monthly mean, cloud + shadow masked ----
  if (want('NDDI') && enough('NDDI', year, COUNT.mod09[i] >= 44, 'MOD09A1')) {
    var clean = mod09a1.map(function (img) {
      var qa = img.select('StateQA');
      var clear = qa.bitwiseAnd(3).eq(0)                 // bits 0-1: cloud state = clear
                    .and(qa.bitwiseAnd(1 << 2).eq(0));   // bit 2: no cloud shadow
      return img.select(['sur_refl_b01', 'sur_refl_b02', 'sur_refl_b06'])
                .multiply(0.0001).updateMask(clear);
    });
    var band = function (b) { return function (c) { return c.select(b).mean(); }; };
    exportStack(monthlyStack(clean, band('sur_refl_b01'), year, 'RED'),  'NDDI', year, 'red_monthly');
    exportStack(monthlyStack(clean, band('sur_refl_b02'), year, 'NIR'),  'NDDI', year, 'nir_monthly');
    exportStack(monthlyStack(clean, band('sur_refl_b06'), year, 'SWIR'), 'NDDI', year, 'swir_monthly');
  }

  // ---- VCI / TCI / VHI: NDVI (MOD13A2, monthly max) and LST (MOD11A2, monthly mean, Kelvin) ----
  var needNdvi = (want('VCI') || want('VHI')) && enough('VCI/VHI', year, COUNT.mod13a2[i] >= 22, 'MOD13A2');
  var needLst  = (want('TCI') || want('VHI')) && enough('TCI/VHI', year, COUNT.mod11[i] >= 44, 'MOD11A2');

  var ndviStack = null, lstStack = null;
  if (needNdvi) {
    ndviStack = monthlyStack(mod13a2, function (c) { return c.select('NDVI').max().multiply(0.0001); }, year, 'NDVI');
  }
  if (needLst) {
    lstStack = monthlyStack(mod11a2, function (c) {
      return c.select('LST_Day_1km').map(function (im) {
        return im.updateMask(im.gt(0)).multiply(0.02);   // 0 = fill, scale 0.02 -> Kelvin
      }).mean();
    }, year, 'LST');
  }
  if (want('VCI') && ndviStack) { exportStack(ndviStack, 'VCI', year, 'ndvi_monthly'); }
  if (want('TCI') && lstStack)  { exportStack(lstStack,  'TCI', year, 'lst_monthly_K'); }
  if (want('VHI') && ndviStack && lstStack) {
    exportStack(ndviStack, 'VHI', year, 'ndvi_monthly');
    exportStack(lstStack,  'VHI', year, 'lst_monthly_K');
  }
});

// ===========================
// 5. SUMMARY
// ===========================
print('Years:', YEARS[0] + ' - ' + YEARS[YEARS.length - 1] + '  (' + YEARS.length + ' years)');
print('Export tasks created:', taskCount, '-> Tasks tab kholo aur RUN dabao');
print('Drive folders: ' + FOLDER_PREFIX + '_<INDEX>_<YEAR>  (sab ko baad mein ek bade folder mein move karo)');
print('Skipped (data catalog mein nahi mila):', skipped.length ? skipped : 'none');
Map.centerObject(pakistan, 5);
Map.addLayer(pakistan, {color: 'black'}, 'Pakistan Boundary');
