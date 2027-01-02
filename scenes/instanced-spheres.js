import {SceneRoot} from "../scene-root.js";
import {random, randomVec3} from "../math/utils.js";
import {InstancedSphere} from "../meshes/instanced-sphere.js";
import {Mat4} from "../math/mat4.js";
import {Color} from "../math/color.js";

export function buildScene(gl) {
    const sceneRoot = new SceneRoot({}, gl);

    let count = 100;

    for (let i = 0; i < count; i++) {
        const pos1 = randomVec3(-5, 5);
        const pos2 = randomVec3(-5, 5);
        const scale = randomVec3(0.5, 1.5);

        // so I'm not sure there is anything actually unique about the InstancedSphere class, like I don't think we need to pass it any properties, it would just have static properties
        sceneRoot.addChild(new InstancedSphere({
            scaleMatrix: Mat4.scale(scale),
            color: Color.random,
            translationMatrix: Mat4.translate(pos1),
            animation: {
                duration: 5,
                unit: "s",
                iterations: "infinite",
                path: "linear",
                direction: "alternate",
                easing: "linear",
                keyframes: [
                    {
                        t: 1,
                        translationMatrix: Mat4.translate(pos2)
                    }
                ]
            }
        }, gl));
    }

    return sceneRoot;
}