// Deducir si la cara de un cliente es de hombre o de mujer a partir de un nombre.
// Primero la persona de contacto; si no hay, un nombre dentro del negocio
// («Peluquería Marisa», «Bar Paco»). Si no se sabe, devuelve null.
// Se puede fijar a mano en Editar contacto (campo `cara`: 'h' o 'm').

const strip = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const HOMBRES = new Set(`
antonio jose manuel francisco juan david javier daniel carlos jesus alejandro miguel rafael pedro angel pablo
sergio fernando jorge luis alberto alvaro diego adrian raul enrique ramon vicente ivan ruben oscar andres joaquin
santiago eduardo victor roberto jaime mario ignacio alfonso salvador marcos ricardo emilio gabriel julian julio
tomas agustin guillermo felix gonzalo hugo marc martin nicolas jordi cristian samuel mariano domingo sebastian
alfredo cesar felipe hector gregorio gerardo lorenzo esteban arturo benito rodrigo valentin aurelio teodoro
abel aitor alex borja cayetano eugenio federico gustavo inigo isidro lucas mateo leo nacho paco pepe manolo
manu fran quique kike chema josema rafa toni tono santi juanjo juanma juanito fernandito pepito paquito
luisito javi dani edu alfonsito curro chus lolo moncho nando cristobal bernardo baltasar ismael josue
joan xavier pau oriol gorka unai mikel jon iker asier eneko ander xabier andoni patxi joseba iñaki inaki
alberto amador anselmo armando benjamin camilo ciriaco clemente cosme damian dionisio elias emiliano ezequiel
fabian fermin florencio fulgencio genaro gines hilario honorio jacinto jeronimo leandro leonardo lucio macario
marcelino matias maximo nemesio norberto octavio pascual patricio porfirio prudencio remigio saturnino segundo
severino silvestre tiburcio ulises urbano venancio wenceslao zacarias
`.split(/\s+/).filter(Boolean));

const MUJERES = new Set(`
maria carmen ana isabel laura dolores pilar josefa teresa rosa cristina marta antonia francisca lucia mercedes
manuela elena paula sara raquel rosario concepcion juana beatriz julia silvia patricia encarnacion nuria monica
irene andrea alba angela rocia rocio sonia montserrat inmaculada sandra alicia margarita esther yolanda natalia
eva noelia clara susana ines victoria marina amparo gloria carolina claudia lorena veronica angeles begoña begona
eugenia nerea sofia emma martina valeria daniela adriana alejandra olga celia lidia miriam vanesa rebeca ruth
diana estela esperanza remedios consuelo milagros soledad asuncion trinidad fatima macarena belen guadalupe
mari marisa marisol maite mamen merche loli lola puri conchi concha charo chelo nieves rosi rosario paqui pepa
pepi toñi tere trini encarna fina fini luisa luisi carla tania aurora reyes sagrario visitacion cristina
alexandra ainhoa amaia aitana leire maialen nahia uxue itziar arantxa arantza edurne garazi idoia irati
judith lourdes magdalena matilde natividad paloma piedad purificacion ramona regina rosalia salome sonsoles
tamara virginia ximena zaira yaiza estefania gema gemma elisa elvira eloisa emilia enriqueta felisa
florencia gabriela herminia hortensia ignacia jacinta jimena leonor liliana lorenza manoli marga mariola
mariana maribel maricarmen marimar mila milagrosa nati noemi ofelia pastora petra primitiva raimunda
rufina sabina samanta sebastiana serafina teodora tomasa valentina vicenta violeta yasmina
`.split(/\s+/).filter(Boolean));

// Palabras de negocio que no son nombres
const NO_NOMBRE = new Set('bar cafe cafeteria restaurante ferreteria panaderia peluqueria farmacia talleres taller hermanos hnos supermercado tienda bazar kiosco carniceria fruteria pescaderia el la los las de del y sa sl s.l. s.a. hijos sucesores casa'.split(' '));

function sexOfToken(t) {
  if (!t || NO_NOMBRE.has(t)) return null;
  if (HOMBRES.has(t)) return 'h';
  if (MUJERES.has(t)) return 'm';
  return null;
}

export function sexFromName(text, { guess = true } = {}) {
  const tokens = strip(text).split(/[^a-zñ]+/).filter(Boolean);
  for (const t of tokens) {
    const s = sexOfToken(t);
    if (s) return s;
  }
  if (guess && tokens.length) {
    const t = tokens.find((x) => !NO_NOMBRE.has(x));
    if (t && t.length > 2) {
      if (/a$/.test(t) && !/(borja|luca|josema|garcia)$/.test(t)) return 'm';
      if (/o$/.test(t)) return 'h';
    }
  }
  return null;
}

export function inferSex(c) {
  if (!c) return null;
  if (c.cara === 'h' || c.cara === 'm') return c.cara;
  // La persona de contacto manda; en el nombre del negocio solo si sale un nombre conocido
  return sexFromName(c.contacto) || sexFromName(c.nombre, { guess: false });
}
