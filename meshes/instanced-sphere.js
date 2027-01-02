import {SceneNode} from "../scene-node.js";

export class InstancedSphere extends SceneNode {
    constructor(props, gl) {
        super(props);

        this.gl = gl;

        // okay we need to figure out what this class is really going to be
        // all instances of this type of sphere will have the same vertices, so they will have the same resolution, so that cannot be a parameter of this class
        // with the radius parameter, we are no longer going to use it to build the vertices of the sphere
        // we will instead just build a unit sphere or maybe a radius 0.5 sphere
        // what makes more sense
        // well when we make the equivalent box class, it looks like it might be convenient to just declare the vertices with a bunch of 1s, which would mean a 2x2 cube
        // so yeah for a sphere that is equivalant to a unit sphere with radius 1
        // then if you wanted to change the radius you would need to use the scale
        // to keep it a sphere, set the xyz scale the same, this could be a helper function

        // right now the only two uniforms we set per object every frame are color and world transform matrix
        // both of those will become instanced attributes
        // one other thing we optionally do is to set a texture on a sphere
        // I'm not sure how to instance that, but it should probably be instanced too
        // right now a texture is read in the fragment shader as a uniform sampler2D, so maybe it could be turned into an attribute, who knows, I think he mentions this in the google io 2011 presentation, I was so busy being in 1st grade that I couldn't attend, neat though that it is still precisely relevant, google must have been way ahead of their time in 2011
        // anyways, we can skip textures for now, just color and transform matrix we will switch to attributes
        // now I wonder, is this class even necessary, is there anything that needs to actually be done here
        // the vertices are not owned by any one instance and neither is the vertex buffer, so should those be static parts of this class or just moved elsewhere, perhaps to SceneRoot

        // there is one thing we need to do which is to facilitate updating the one matrix gpu buffer
        // in the webgl2fundamentals article, he every frame binds the matrix buffer once then calls bufferSubData to get all of the matrix data from the gpu to the gpu
        // he was able to do this by keeping the matrix data in the cpu all in one float32array, so that strategy just saves memory since you are not double allocating the memory for the matrices
        // but it looks to me like all of the data needs to be copied from the cpu to the gpu every frame, so yeah there are some gains by optimizing it on the cpu side
        // I wonder if bufferSubData could edit only parts of the gpu buffer for the matrices that changed, or if that would not be any more optimal than just doing it all at once, looks like bufferSubData can update segments of a buffer in webgl2, which is great, that means we can make our code just update the matrices that have changed since the last frame, however then that would be a bunch of bufferSubData calls, whereas if we just copied the whole buffer every frame it would be one bufferSubData call, I don't know which would be faster, we would have to experiment
        // I want to check the google io code to see if every frame they are copying a complete buffer with all the matrices from the cpu to the gpu
        // maybe this is a fast operation
        // okay in the google code they copy the whole buffer from the cpu to gpu every frame using bufferData
        // there are some interesting points from the google code
        // they use multiple instancing sets, it seems like there is a cap in the size of an instanced set, they use numModelsPerBuffer = 65536 / numVertsPerModel, I don't know exactly why they do this, I'll have to test the limits myself
        // for my purposes, I think we can assume all of the current scenes easily fit in the limit, so we can have just one set and then if we push the limit we can see where it throws an error or stops working or whatever
        // okay I think I pretty much get how this works

        // I don't really think there are any unique properties that an instanced sphere would need to declare, it's just going to be setting basic SceneNode properties, that's kind of the point
        // so we should just declare some static properties for the vertices and such
        // also importantly we need to be tracking the instances of these in the SceneRoot
        // we could take a recursive approach where each SceneNode tracks what's in its subtree, and when addChild or removeChild are called, a notification is passed up to the SceneRoot with the InstancedSpheres to add or remove from the SceneRoot's array
        // again I'm wondering if we even need this class, but why not, it doesn't hurt
        // the texture and shader are currently properties of SceneObject, they could be moved to SceneNode, it wouldn't change anything
        // hmm, idk, I'm just gonna start writing this class

    }
}






















