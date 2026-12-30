shader_type spatial;
render_mode cull_disabled, diffuse_burley;
// Árbol lejano: una foto del modelo que gira para mirar a la cámara
uniform sampler2D foto : source_color, filter_linear_mipmap;
uniform float desde = 0.0; // más cerca que esto se ve el modelo de verdad
uniform vec4 tinte : source_color = vec4(1.0);
varying float var_color;
void vertex() {
	vec3 o = MODEL_MATRIX[3].xyz; float e = length(MODEL_MATRIX[1].xyz);
	vec3 d = CAMERA_POSITION_WORLD - o; d.y = 0.0; d = normalize(d + vec3(0.0001));
	vec3 x = vec3(d.z, 0.0, -d.x);
	vec3 w = o + (x * VERTEX.x + vec3(0.0, VERTEX.y, 0.0)) * e;
	VERTEX = (inverse(MODEL_MATRIX) * vec4(w, 1.0)).xyz;
	if (distance(CAMERA_POSITION_WORLD, o) < desde) VERTEX = vec3(0.0);
	NORMAL = normalize((inverse(MODEL_MATRIX) * vec4(normalize(d * 0.6 + vec3(0.0, 0.9, 0.0) + x * (UV.x - 0.5) * 1.2), 0.0)).xyz);
	var_color = fract(sin(dot(o.xz, vec2(12.9898, 78.233))) * 43758.5453);
}
void fragment() {
	vec4 c = texture(foto, UV);
	ALBEDO = c.rgb * tinte.rgb * mix(0.75, 1.15, var_color);
	if (c.a < 0.35) discard;
	ROUGHNESS = 0.9; SPECULAR = 0.1;
}
