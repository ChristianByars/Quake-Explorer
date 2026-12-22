// Checked on 2026-12-21. Sizes, places and depths are from the USGS earthquake catalogue; dates are local.
// Tolls and descriptions were checked against USGS, NOAA and national agencies.

export const PLATE={AF:"African",AN:"Antarctic",SO:"Somali",IN:"Indian",AU:"Australian",EU:"Eurasian",NA:"North American",SA:"South American",NZ:"Nazca",PA:"Pacific",CO:"Cocos",CA:"Caribbean",AR:"Arabian",PS:"Philippine Sea",JF:"Juan de Fuca",SC:"Scotia",OK:"Okhotsk",AM:"Amur",YA:"Yangtze",SU:"Sunda",ON:"Okinawa",MA:"Mariana",BS:"Banda Sea",BH:"Bird's Head",MS:"Molucca Sea",TI:"Timor",CL:"Caroline",NB:"North Bismarck",SB:"South Bismarck",SS:"Solomon Sea",MN:"Manus",WL:"Woodlark",NH:"New Hebrides",CR:"Conway Reef",BR:"Balmoral Reef",FT:"Futuna",NI:"Niuafo'ou",TO:"Tonga",KE:"Kermadec",AP:"Altiplano",ND:"North Andes",PM:"Panama",RI:"Rivera",GP:"Galápagos",EA:"Easter",JZ:"Juan Fernández",SW:"South Sandwich",SL:"Shetland",AT:"Anatolian",AS:"Aegean Sea",BU:"Burma",MO:"Maoke"};

export const HIST=[
 {n:"Valdivia, Chile",y:"May 22, 1960",M:9.5,lat:-38.14,lon:-73.41,d:25,f:"The strongest earthquake ever recorded. Its tsunami crossed the Pacific and struck Hawaii and Japan many hours later."},
 {n:"Prince William Sound, Alaska",y:"March 27, 1964",M:9.2,lat:60.91,lon:-147.34,d:25,f:"The strongest quake in US history. The ground shook for up to four and a half minutes."},
 {n:"Sumatra and the Andaman Islands",y:"December 26, 2004",M:9.1,lat:3.3,lon:95.98,d:30,f:"About 1,300 km of fault broke. The tsunami left about 228,000 people dead or missing in 14 countries."},
 {n:"Tōhoku, Japan",y:"March 11, 2011",M:9.1,lat:38.3,lon:142.37,d:29,f:"The seafloor near the trench lurched about 50 m, and part of Japan's coast moved 5.3 m. The tsunami caused the Fukushima nuclear disaster."},
 {n:"San Francisco, California",y:"April 18, 1906",M:7.9,lat:37.75,lon:-122.55,d:12,f:"About 480 km of the San Andreas fault broke. Fires after the quake destroyed much of the city."},
 {n:"Gorkha, Nepal",y:"April 25, 2015",M:7.8,lat:28.23,lon:84.73,d:8,f:"The Indian plate pushing under Asia, the same collision that builds the Himalayas. Nearly 9,000 people died."},
 {n:"Kahramanmaraş, Turkey and Syria",y:"February 6, 2023",M:7.8,lat:37.23,lon:37.02,d:10,f:"A second M7.5 quake struck nine hours later. More than 50,000 people died."},
 {n:"Haiti",y:"January 12, 2010",M:7.0,lat:18.44,lon:-72.57,d:13,f:"A shallow quake close to Port-au-Prince. Far smaller than the giants on this list, but among the deadliest of the century because of where it struck."},
 {n:"Northridge, Los Angeles",y:"January 17, 1994",M:6.7,lat:34.21,lon:-118.54,d:18,f:"It struck right under the San Fernando Valley on a fault nobody knew about, and became one of the costliest quakes in US history."},
 {n:"Deep under Bolivia",y:"June 8, 1994",M:8.2,lat:-13.84,lon:-67.55,d:631,f:"So deep, 631 km, that it did little damage, yet it was felt as far away as Toronto. Deep quakes happen inside a plate diving into the mantle."}];

/** The famous quakes, in the same shape as this week's. The time only puts them in order. */
export const FAMOUS = HIST.map(h => ({ famous: true, id: h.n, place: h.n, date: h.y, time: Date.parse(h.y), mag: h.M, lat: h.lat, lon: h.lon, depth: h.d, text: h.f }));
