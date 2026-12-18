/* Bảng hệ tọa độ Việt Nam sinh tự động từ cơ sở dữ liệu PROJ (tao_crs_vn.py): đừng sửa tay.
   ten, wkt (.prj ESRI), ell [a, 1/f], geog, tm {cm, lat0, k0, fe, fn}, towgs84 (7 tham số về WGS 84, quy ước position vector). */
const CRS_VN = {
"4756": {
"ten": "VN-2000 (độ)",
"wkt": "GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]]",
"ell": [
6378137.0,
298.257223563
],
"geog": true,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
]
},
"3405": {
"ten": "VN-2000 / UTM múi 48N",
"wkt": "PROJCS[\"VN_2000_UTM_Zone_48N\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",105.0],PARAMETER[\"Scale_Factor\",0.9996],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 105.0,
"lat0": 0.0,
"k0": 0.9996,
"fe": 500000.0,
"fn": 0.0
}
},
"3406": {
"ten": "VN-2000 / UTM múi 49N",
"wkt": "PROJCS[\"VN_2000_UTM_Zone_49N\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",111.0],PARAMETER[\"Scale_Factor\",0.9996],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 111.0,
"lat0": 0.0,
"k0": 0.9996,
"fe": 500000.0,
"fn": 0.0
}
},
"5896": {
"ten": "VN-2000 / TM-3 múi 481",
"wkt": "PROJCS[\"VN_2000_TM-3_zone_481\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",102.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 102.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"5897": {
"ten": "VN-2000 / TM-3 múi 482",
"wkt": "PROJCS[\"VN_2000_TM-3_zone_482\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",105.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 105.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"5898": {
"ten": "VN-2000 / TM-3 múi 491",
"wkt": "PROJCS[\"VN_2000_TM-3_zone_491\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",108.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 108.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"5899": {
"ten": "VN-2000 / TM-3 107-45",
"wkt": "PROJCS[\"VN_2000_TM-3_107-45\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",107.75],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 107.75,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9205": {
"ten": "VN-2000 / TM-3 103-00",
"wkt": "PROJCS[\"VN-2000_TM-3_103-00\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",103.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 103.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9206": {
"ten": "VN-2000 / TM-3 104-00",
"wkt": "PROJCS[\"VN-2000_TM-3_104-00\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",104.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 104.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9207": {
"ten": "VN-2000 / TM-3 104-30",
"wkt": "PROJCS[\"VN-2000_TM-3_104-30\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",104.5],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 104.5,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9208": {
"ten": "VN-2000 / TM-3 104-45",
"wkt": "PROJCS[\"VN-2000_TM-3_104-45\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",104.75],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 104.75,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9209": {
"ten": "VN-2000 / TM-3 105-30",
"wkt": "PROJCS[\"VN-2000_TM-3_105-30\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",105.5],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 105.5,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9210": {
"ten": "VN-2000 / TM-3 105-45",
"wkt": "PROJCS[\"VN-2000_TM-3_105-45\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",105.75],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 105.75,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9211": {
"ten": "VN-2000 / TM-3 106-00",
"wkt": "PROJCS[\"VN-2000_TM-3_106-00\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",106.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 106.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9212": {
"ten": "VN-2000 / TM-3 106-15",
"wkt": "PROJCS[\"VN-2000_TM-3_106-15\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",106.25],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 106.25,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9213": {
"ten": "VN-2000 / TM-3 106-30",
"wkt": "PROJCS[\"VN-2000_TM-3_106-30\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",106.5],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 106.5,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9214": {
"ten": "VN-2000 / TM-3 107-00",
"wkt": "PROJCS[\"VN-2000_TM-3_107-00\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",107.0],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 107.0,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9215": {
"ten": "VN-2000 / TM-3 107-15",
"wkt": "PROJCS[\"VN-2000_TM-3_107-15\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",107.25],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 107.25,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9216": {
"ten": "VN-2000 / TM-3 107-30",
"wkt": "PROJCS[\"VN-2000_TM-3_107-30\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",107.5],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 107.5,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9217": {
"ten": "VN-2000 / TM-3 108-15",
"wkt": "PROJCS[\"VN-2000_TM-3_108-15\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",108.25],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 108.25,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"9218": {
"ten": "VN-2000 / TM-3 108-30",
"wkt": "PROJCS[\"VN-2000_TM-3_108-30\",GEOGCS[\"GCS_VN_2000\",DATUM[\"D_Vietnam_2000\",SPHEROID[\"WGS_1984\",6378137.0,298.257223563]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",108.5],PARAMETER[\"Scale_Factor\",0.9999],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378137.0,
298.257223563
],
"geog": false,
"towgs84": [
-191.90441429,
-39.30318279,
-111.45032835,
0.00928836,
-0.01975479,
0.00427372,
0.252906278
],
"tm": {
"cm": 108.5,
"lat0": 0.0,
"k0": 0.9999,
"fe": 500000.0,
"fn": 0.0
}
},
"4147": {
"ten": "Hà Nội 1972 (độ)",
"wkt": "GEOGCS[\"GCS_Hanoi_1972\",DATUM[\"D_Hanoi_1972\",SPHEROID[\"Krasovsky_1940\",6378245.0,298.3]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]]",
"ell": [
6378245.0,
298.3
],
"geog": true,
"towgs84": [
-17.51,
-108.32,
-62.39,
0,
0,
0,
0
],
"sai_so_m": 5
},
"2044": {
"ten": "Hà Nội 1972 / Gauss-Kruger múi 18",
"wkt": "PROJCS[\"Hanoi_1972_GK_Zone_18\",GEOGCS[\"GCS_Hanoi_1972\",DATUM[\"D_Hanoi_1972\",SPHEROID[\"Krasovsky_1940\",6378245.0,298.3]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Gauss_Kruger\"],PARAMETER[\"False_Easting\",18500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",105.0],PARAMETER[\"Scale_Factor\",1.0],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378245.0,
298.3
],
"geog": false,
"towgs84": [
-17.51,
-108.32,
-62.39,
0,
0,
0,
0
],
"sai_so_m": 5,
"tm": {
"cm": 105.0,
"lat0": 0.0,
"k0": 1.0,
"fe": 18500000.0,
"fn": 0.0
}
},
"2045": {
"ten": "Hà Nội 1972 / Gauss-Kruger múi 19",
"wkt": "PROJCS[\"Hanoi_1972_GK_Zone_19\",GEOGCS[\"GCS_Hanoi_1972\",DATUM[\"D_Hanoi_1972\",SPHEROID[\"Krasovsky_1940\",6378245.0,298.3]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Gauss_Kruger\"],PARAMETER[\"False_Easting\",19500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",111.0],PARAMETER[\"Scale_Factor\",1.0],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378245.0,
298.3
],
"geog": false,
"towgs84": [
-17.51,
-108.32,
-62.39,
0,
0,
0,
0
],
"sai_so_m": 5,
"tm": {
"cm": 111.0,
"lat0": 0.0,
"k0": 1.0,
"fe": 19500000.0,
"fn": 0.0
}
},
"2093": {
"ten": "Hà Nội 1972 / GK 106 NE",
"wkt": "PROJCS[\"Hanoi_1972_GK_106_NE\",GEOGCS[\"GCS_Hanoi_1972\",DATUM[\"D_Hanoi_1972\",SPHEROID[\"Krasovsky_1940\",6378245.0,298.3]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",106.0],PARAMETER[\"Scale_Factor\",1.0],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6378245.0,
298.3
],
"geog": false,
"towgs84": [
-17.51,
-108.32,
-62.39,
0,
0,
0,
0
],
"sai_so_m": 5,
"tm": {
"cm": 106.0,
"lat0": 0.0,
"k0": 1.0,
"fe": 500000.0,
"fn": 0.0
}
},
"4131": {
"ten": "Indian 1960 (độ)",
"wkt": "GEOGCS[\"GCS_Indian_1960\",DATUM[\"D_Indian_1960\",SPHEROID[\"Everest_Adjustment_1937\",6377276.345,300.8017]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]]",
"ell": [
6377276.345,
300.8017
],
"geog": true,
"towgs84": [
198.0,
881.0,
317.0,
0,
0,
0,
0
],
"sai_so_m": 44
},
"3148": {
"ten": "Indian 1960 / UTM múi 48N",
"wkt": "PROJCS[\"Indian_1960_UTM_Zone_48N\",GEOGCS[\"GCS_Indian_1960\",DATUM[\"D_Indian_1960\",SPHEROID[\"Everest_Adjustment_1937\",6377276.345,300.8017]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",105.0],PARAMETER[\"Scale_Factor\",0.9996],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6377276.345,
300.8017
],
"geog": false,
"towgs84": [
198.0,
881.0,
317.0,
0,
0,
0,
0
],
"sai_so_m": 44,
"tm": {
"cm": 105.0,
"lat0": 0.0,
"k0": 0.9996,
"fe": 500000.0,
"fn": 0.0
}
},
"3149": {
"ten": "Indian 1960 / UTM múi 49N",
"wkt": "PROJCS[\"Indian_1960_UTM_Zone_49N\",GEOGCS[\"GCS_Indian_1960\",DATUM[\"D_Indian_1960\",SPHEROID[\"Everest_Adjustment_1937\",6377276.345,300.8017]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",111.0],PARAMETER[\"Scale_Factor\",0.9996],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6377276.345,
300.8017
],
"geog": false,
"towgs84": [
198.0,
881.0,
317.0,
0,
0,
0,
0
],
"sai_so_m": 44,
"tm": {
"cm": 111.0,
"lat0": 0.0,
"k0": 0.9996,
"fe": 500000.0,
"fn": 0.0
}
},
"3176": {
"ten": "Indian 1960 / TM 106 NE",
"wkt": "PROJCS[\"Indian_1960_TM_106NE\",GEOGCS[\"GCS_Indian_1960\",DATUM[\"D_Indian_1960\",SPHEROID[\"Everest_Adjustment_1937\",6377276.345,300.8017]],PRIMEM[\"Greenwich\",0.0],UNIT[\"Degree\",0.0174532925199433]],PROJECTION[\"Transverse_Mercator\"],PARAMETER[\"False_Easting\",500000.0],PARAMETER[\"False_Northing\",0.0],PARAMETER[\"Central_Meridian\",106.0],PARAMETER[\"Scale_Factor\",0.9996],PARAMETER[\"Latitude_Of_Origin\",0.0],UNIT[\"Meter\",1.0]]",
"ell": [
6377276.345,
300.8017
],
"geog": false,
"towgs84": [
198.0,
881.0,
317.0,
0,
0,
0,
0
],
"sai_so_m": 44,
"tm": {
"cm": 106.0,
"lat0": 0.0,
"k0": 0.9996,
"fe": 500000.0,
"fn": 0.0
}
}
};
