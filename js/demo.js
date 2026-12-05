// Clientes inventados para probar la app antes de tener el Excel.
// Las posiciones son aproximadas, alrededor del centro de cada pueblo.
export const DEMO = [
  ['Gestoría Ruiz', 'Luis', '916 82 11 40', 'Calle Madrid 20', '28901', 'Getafe', 40.3057, -3.7315],
  ['Asesoría Gil Hermanos', 'Rosa', '916 95 32 10', 'Avenida de Juan Carlos I 8', '28912', 'Leganés', 40.3311, -3.7636],
  ['Clínica Dental Alcorcón', 'Carmen', '612 334 556', 'Calle Mayor 14', '28921', 'Alcorcón', 40.3459, -3.8248],
  ['Constructora Móstoles Sur', 'Andrés', '916 47 01 22', 'Calle Simón Hernández 31', '28936', 'Móstoles', 40.3221, -3.8650],
  ['Seguros Lozano', 'Pilar', '916 90 44 05', 'Calle de Leganés 18', '28945', 'Fuenlabrada', 40.2842, -3.7942],
  ['Notaría Plaza Mayor', 'Elena', '918 89 20 11', 'Plaza de Cervantes 4', '28801', 'Alcalá de Henares', 40.4818, -3.3640],
  ['Hotel Real Torrejón', 'Javier', '916 75 60 30', 'Calle Hospital 7', '28850', 'Torrejón de Ardoz', 40.4572, -3.4790],
  ['Inmobiliaria Valdavia', 'Lola', '916 52 14 70', 'Calle Marqués de la Valdavia 50', '28100', 'Alcobendas', 40.5419, -3.6370],
  ['Abogados Los Arcos', 'Fernando', '916 37 22 81', 'Calle Real 26', '28231', 'Las Rozas de Madrid', 40.4929, -3.8737],
  ['Arquitectos Pozuelo', 'Marta', '913 52 07 19', 'Calle Hospital 3', '28224', 'Pozuelo de Alarcón', 40.4350, -3.8137],
  ['Colegio Gran Vía', 'Sergio', '916 34 50 12', 'Gran Vía 15', '28220', 'Majadahonda', 40.4730, -3.8720],
  ['Autoescuela Parla Centro', 'Antonio', '645 220 118', 'Calle Real 40', '28981', 'Parla', 40.2369, -3.7672],
  ['Logística Pinto', 'Isabel', '916 91 33 40', 'Calle Maestra María del Rosario 9', '28320', 'Pinto', 40.2416, -3.6998],
  ['Distribuciones Valdemoro', 'Raúl', '918 95 10 26', 'Plaza de la Constitución 2', '28340', 'Valdemoro', 40.1906, -3.6786],
  ['Residencia Aranjuez', 'Teresa', '918 91 03 52', 'Calle del Capitán 21', '28300', 'Aranjuez', 40.0326, -3.6036],
  ['Ingeniería Sierra', 'Pedro', '918 51 36 70', 'Calle Real 55', '28400', 'Collado Villalba', 40.6352, -4.0047],
  ['Laboratorio Tres Cantos', 'Nuria', '918 04 11 90', 'Avenida de los Labradores 6', '28760', 'Tres Cantos', 40.6007, -3.7082],
  ['Concesionario Sanse', 'Miguel', '916 53 29 44', 'Calle Real 33', '28701', 'San Sebastián de los Reyes', 40.5474, -3.6261],
  ['Transportes Coslada', 'Juan', '916 73 87 10', 'Avenida del Plantío 12', '28821', 'Coslada', 40.4260, -3.5613],
  ['Centro Médico Rivas', 'Laura', '916 66 02 33', 'Avenida de Covibar 5', '28523', 'Rivas-Vaciamadrid', 40.3537, -3.5417],
  ['Imprenta Arganda', 'Ramón', '918 71 13 05', 'Calle Real 18', '28500', 'Arganda del Rey', 40.3009, -3.4378],
  ['Consultora Chamberí', 'Sonia', '914 47 21 60', 'Calle de Santa Engracia 70', '28010', 'Madrid', 40.4366, -3.7003],
  ['Copistería Vallecas', 'Diego', '914 78 55 12', 'Avenida de la Albufera 120', '28038', 'Madrid', 40.3937, -3.6648],
  ['Despacho Carabanchel', 'Manuel', '914 61 08 77', 'Calle General Ricardos 95', '28019', 'Madrid', 40.3909, -3.7240],
];

export function demoClients(newClient) {
  return DEMO.map(([nombre, contacto, telefono, direccion, cp, poblacion, lat, lng]) => {
    const c = newClient({ nombre, contacto, telefono, direccion, cp, poblacion });
    c.lat = lat;
    c.lng = lng;
    c.geo = 'exacta';
    c.origen = 'ejemplo';
    return c;
  });
}
