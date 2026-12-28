# WAGE Game Engine (WebGL Awesome Game Engine)

I'm developing a game engine using WebGL, which I will use to produce some 3D games for the web.

This is an ongoing learning exercise, where I set some goals or visions for the kind of games I want to make, and then I progressively learn the necessary game engine techniques and math by programming them myself. Therefore, no AI code is allowed in this project, and I'm going to generally avoid using any external libraries.

These are the features I've worked on so far:
<ul>
  <li>Phong shader, see <a href="https://github.com/bstone100/WAGE/blob/main/materials/phong.frag.glsl">materials/phong.frag.glsl</a></li>
  <li>Matrix math library, see <a href="https://github.com/bstone100/WAGE/blob/main/math/mat4.js">math/mat4.js</a></li>
  <li>Keyframe animation system, see <a href="https://github.com/bstone100/WAGE/blob/main/scene-node.js#L489">scene-node.js animateForward()</a></li>
  <li>Physics for bouncing and rolling balls, see <a href="https://github.com/bstone100/WAGE/blob/main/scene-node.js#L352">scene-node.js integrateForward() and detectCollisions()</a> and <a href="https://github.com/bstone100/WAGE/blob/main/meshes/sphere.js">meshes/sphere.js</a></li>
  <li>Scripting system with JSON or JavaScript, see <a href="https://github.com/bstone100/WAGE/blob/main/helpers.js#L217">helpers.js loadSceneGraphFile()</a> and the various scenes in <a href="https://github.com/bstone100/WAGE/tree/main/scenes">scenes/</a></li>
  <li>Rigging system for kinematic trees</li>
</ul>

See <a href="https://github.com/bstone100/WAGE/blob/main/TODO.md">TODO.md</a> for a running list of features, bugs, tasks, and ideas.

